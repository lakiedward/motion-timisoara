#!/bin/sh
set -eu

database="$1"
sql() { psql -XAtq -v ON_ERROR_STOP=1 -U supabase_admin -d "$database" "$@"; }
hold() {
  sql -c "begin; $1; select pg_sleep(2); $2; commit" >/dev/null 2>/tmp/first &
  first=$!
  attempt=0
  until [ "$(sql -c "select count(*) from pg_stat_activity where wait_event='PgSleep'")" = 1 ]; do
    attempt=$((attempt + 1))
    test "$attempt" -lt 100
    sleep 0.05
  done
  sql -c "begin; $3; commit" >/dev/null
  wait "$first" || { cat /tmp/first; exit 1; }
}
state() {
  sql -c "select payment.status || ':' || payment.amount_refunded || ':' || enrollment.status || ':' || refund.reason
    from public.payments payment join public.enrollments enrollment on enrollment.id = payment.enrollment_id
    join public.payment_refunds refund on refund.payment_id = payment.id where payment.id = public.test_id(300 + $1)"
}
delete_parts() { echo "select 1 from public.profiles where id = public.test_id($1) for update"; }
cleared='REFUNDED:5000:CANCELLED:Motiv șters odată cu contul.'

hold "select public.test_refund(5, 'Mara pleacă')" 'select 1' 'select public.test_delete(5)'
test "$(state 5)" = "$cleared"
hold 'select public.test_delete(6)' 'select 1' "select public.test_refund(6, 'Mara pleacă')"
test "$(state 6)" = 'REFUNDED:5000:CANCELLED:Mara pleacă'
hold "$(delete_parts 7)" 'select public.test_delete(7)' "select public.test_refund(7, 'Mara pleacă')"
test "$(state 7)" = "$cleared"

for i in 9 10 11; do sql -c "select public.test_refund($i, 'Mara pleacă')" >/dev/null; done
hold 'select public.test_settle(9)' 'select 1' 'select public.test_delete(9)'
hold 'select public.test_delete(10)' 'select 1' 'select public.test_settle(10)'
hold "$(delete_parts 11)" 'select public.test_delete(11)' 'select public.test_settle(11)'
for i in 9 10 11; do test "$(state $i)" = "$cleared"; done

pair="select 1 from public.payments where gateway_txn_id = 'cs_test_12' order by"
hold "$pair created_at desc, id desc limit 1 for update" "$pair created_at, id limit 1 for update" 'select public.test_delete(12)'
test "$(sql -c 'select deleted_at is not null from public.profiles where id = public.test_id(12)')" = t

sql -c "create function public.test_wait() returns trigger language plpgsql as \$\$ begin perform pg_sleep(1); return new; end \$\$;
  create trigger test_wait before update of amount_refunded on public.payments for each row
    when (new.gateway_txn_id in ('cs_test_13', 'cs_test_14') or new.id = public.test_id(308)) execute function public.test_wait()"
delete_after() {
  attempt=0
  until [ "$(sql -c "select count(*) from pg_stat_activity where wait_event='PgSleep'")" = 1 ]; do
    attempt=$((attempt + 1))
    test "$attempt" -lt 100
    sleep 0.05
  done
  sql -c "begin; select public.test_delete($i); commit" >/dev/null
  wait "$1" || { cat /tmp/first; exit 1; }
  test "$(state "$i")" = "$cleared"
}
i=8
sql -c "select public.test_refund(8, 'Mara pleacă')" >/dev/null 2>/tmp/first &
delete_after $!
for i in 13 14; do
  sql -c "insert into public.payment_refunds(payment_id, method, amount, reason, status, origin, stripe_refund_id, cancel_enrollment)
    select id, 'CARD', 5000, 'Mara pleacă', 'pending', 'STRIPE', 're_family$i', true
    from public.payments where gateway_txn_id = 'cs_test_$i' order by enrollment_id $([ $i = 13 ] && echo asc || echo desc)"
  sql -c "with numbered as (select refund.id, row_number() over (order by payment.enrollment_id $([ $i = 13 ] && echo asc || echo desc)) n
      from public.payment_refunds refund join public.payments payment on payment.id = refund.payment_id where stripe_refund_id = 're_family$i')
    update public.payment_refunds refund set created_at = now() + n * interval '1 second' from numbered where numbered.id = refund.id"
  sql -c "select public.record_stripe_refund('re_family$i', null, null, null, 10000, 'RON', 'succeeded', null)" >/dev/null 2>/tmp/first &
  delete_after $!
  test "$(state $((i + 50)))" = "$cleared"
done

if sql -1 -c "drop function public.settle_payment_refund(uuid, text, text, text);
  create function public.settle_payment_refund(uuid, text, text, text) returns void language sql as ''" \
  -f /tmp/migrations/00228_account_deletion_reasons.sql >/dev/null 2>/tmp/refusal; then exit 1; fi
grep -q 'se aplică după 00226' /tmp/refusal
if sql -1 -c 'alter table public.payments drop column deposit_paid_at cascade' \
  -f /tmp/migrations/00228_account_deletion_reasons.sql >/dev/null 2>/tmp/refusal; then exit 1; fi
grep -q 'se aplică după 00203' /tmp/refusal
echo 'Reasons keep no names after account deletion'

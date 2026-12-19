#!/bin/sh
set -eu

database="$1"
sql() { psql -XAtq -v ON_ERROR_STOP=1 -U supabase_admin -d "$database" "$@"; }
pick() { echo "(select public.test_id($1+i) from public.test_cases where kind='COURSE' and label='$2')"; }
parent="set local \"request.jwt.claim.sub\"='c4ca4238-a0b9-2382-0dcc-509a6f75849b'; set local role authenticated"
wait_for_hold() {
  attempt=0
  until [ "$(sql -c "select count(*) from pg_stat_activity where wait_event='PgSleep'")" = 1 ]; do
    attempt=$((attempt + 1))
    test "$attempt" -lt 100
    sleep 0.05
  done
}

child="$(sql -c "select $(pick 100 'cash unpaid')")"
payment="$(sql -c "select $(pick 300 'cash unpaid')")"
sql -c "begin; select 1 from public.enrollments where child_id='$child' for update;
  update public.payments set status='SUCCEEDED', paid_at=now() where id='$payment'; select pg_sleep(2); commit" >/dev/null &
first=$!
wait_for_hold
if sql -c "begin; $parent; select public.delete_child_profile('$child', false); commit" >/dev/null 2>/tmp/refusal; then
  echo 'The child was deleted while its payment was being confirmed'
  exit 1
fi
wait "$first"
grep -q 's-a schimbat' /tmp/refusal
test "$(sql -c "select status from public.payments where id='$payment'")" = SUCCEEDED

child="$(sql -c "select $(pick 100 'cash paid')")"
sql -c "begin; $parent; select public.delete_child_profile('$child', true); select pg_sleep(2); commit" >/dev/null &
first=$!
wait_for_hold
if sql -c "insert into public.enrollments(kind, entity_id, child_id, status)
  select 'CAMP', public.test_id(10), '$child', 'PENDING'" >/dev/null 2>/tmp/refusal; then
  echo 'A child was enrolled while being deleted'
  exit 1
fi
wait "$first"
grep -q 'a fost șters' /tmp/refusal

child="$(sql -c "select $(pick 100 'card paid')")"
sql -c "begin; $parent; select public.delete_child_profile('$child', true); select pg_sleep(2); commit" >/dev/null &
first=$!
wait_for_hold
if sql -c "begin; $parent; select public.delete_child_profile('$child', true); commit" >/dev/null 2>/tmp/refusal; then
  echo 'The same child was deleted twice'
  exit 1
fi
wait "$first"
grep -q 'nu este în contul tău' /tmp/refusal

busy() {
  if sql -c "begin; $parent; $1; commit" >/dev/null 2>/tmp/refusal; then
    echo "Accepted while a payment was changing: $1"
    exit 1
  fi
  grep -q "$2" /tmp/refusal
}
for kind in ACTIVITY CAMP; do
  child="$(sql -c "select public.test_id(100+i) from public.test_cases where kind='$kind' and label='cash unpaid'")"
  payment="$(sql -c "select public.test_id(300+i) from public.test_cases where kind='$kind' and label='cash unpaid'")"
  sql -c "begin; update public.payments set status='SUCCEEDED', paid_at=now() where id='$payment'; select pg_sleep(2); commit" >/dev/null &
  first=$!
  wait_for_hold
  if [ "$kind" = ACTIVITY ]; then
    busy "delete from public.children where id='$child'" 'nu se poate șterge direct'
  else
    busy "select public.delete_child_profile('$child', false)" 'se actualizează chiar acum'
  fi
  wait "$first"
  test "$(sql -c "select status from public.payments where id='$payment'")" = SUCCEEDED
done

child="$(sql -c "select public.test_id(100+i) from public.test_cases where kind='ACTIVITY' and label='cash paid'")"
payment="$(sql -c "select public.test_id(300+i) from public.test_cases where kind='ACTIVITY' and label='cash paid'")"
admin="$(sql -c "select id from public.profiles where role='ADMIN' limit 1")"
sql -c "begin; select 1 from public.payments where id='$payment' for update; select pg_sleep(2);
  select public.begin_payment_refund('PAYMENT', '$payment', amount, 'Motiv test', '$admin', true)
  from public.payments where id='$payment'; commit" >/dev/null &
first=$!
wait_for_hold
busy "select public.delete_child_profile('$child', true)" 'se actualizează chiar acum'
wait "$first"
sql -c "begin; $parent; select public.delete_child_profile('$child', true); commit" >/dev/null
test "$(sql -c "select payment.status || ':' || enrollment.status || ':' || refund.description_snapshot
  from public.payments payment join public.enrollments enrollment on enrollment.id = payment.enrollment_id
  join public.payment_refunds refund on refund.payment_id = payment.id where payment.id='$payment'")" = REFUNDED:CANCELLED:ACTIVITY

case_ids() {
  child="$(sql -c "select public.test_id(100+i) from public.test_cases where kind='$1' and label='$2'")"
  payment="$(sql -c "select public.test_id(300+i) from public.test_cases where kind='$1' and label='$2'")"
}
case_ids ACTIVITY 'card paid'
refund="$(sql -c "select (public.begin_payment_refund('PAYMENT', '$payment', amount, 'Motiv test', '$admin', true)).id from public.payments where id='$payment'")"
sql -c "begin; select 1 from public.payment_refunds where id='$refund' for update; select pg_sleep(2);
  select public.settle_payment_refund('$refund', 're_test1', 'succeeded', null); commit" >/dev/null &
first=$!
wait_for_hold
busy "select public.delete_child_profile('$child', true)" 'se actualizează chiar acum'
wait "$first"
test "$(sql -c "select status || ':' || (amount_refunded = amount) from public.payments where id='$payment'")" = REFUNDED:true

case_ids ACTIVITY 'card pending'
sql -c "begin; select 1 from public.enrollments where child_id='$child' for update; select pg_sleep(2);
  update public.enrollments set status='ACTIVE' where child_id='$child';
  update public.payments set status='SUCCEEDED', paid_at=now() where id='$payment'; commit" >/dev/null &
first=$!
wait_for_hold
busy "delete from public.children where id='$child'" 'nu se poate șterge direct'
wait "$first"
test "$(sql -c "select status from public.payments where id='$payment'")" = SUCCEEDED

sql -c "begin; select 1 from public.children where id='$child' for share; select pg_sleep(2); commit" >/dev/null &
first=$!
wait_for_hold
busy "select public.delete_child_profile('$child', true)" 'Datele copilului se actualizează'
wait "$first"

for missing in '00203:alter table public.payments drop column deposit_paid_at cascade' \
  '00218:drop function private.child_has_history(uuid) cascade' \
  '00219:drop function private.request_payment_release() cascade'; do
  if sql -1 -c "${missing#*:}" -f /tmp/migrations/00220_child_profile_deletion.sql >/dev/null 2>/tmp/refusal; then exit 1; fi
  grep -q "se aplică după ${missing%%:*}" /tmp/refusal
done
echo 'Child profile deletion clears personal data and keeps the history'

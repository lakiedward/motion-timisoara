#!/bin/sh
set -eu

database="$1"
sql() { psql -XAtq -v ON_ERROR_STOP=1 -U supabase_admin -d "$database" "$@"; }
wait_for_hold() {
  attempt=0
  until [ "$(sql -c "select count(*) from pg_stat_activity where wait_event='PgSleep'")" = 1 ]; do
    attempt=$((attempt + 1))
    test "$attempt" -lt 100
    sleep 0.05
  done
}
delete_account() {
  sql -c "begin; set local \"request.jwt.claim.sub\"='$parent'; set local role authenticated;
    select public.delete_my_account(); commit" >/dev/null
}
settle() {
  sql -c "select public.settle_payment_refund('$refund', 're_test', 'succeeded', null)" >/dev/null
}

sql -c "create function public.test_hold() returns trigger language plpgsql as
  \$\$ begin perform pg_sleep(2); return new; end \$\$"
admin="$(sql -c "select public.test_id(12)")"
for adult in true false; do
  for first in delete_account settle; do
    person="$(sql -c "select nextval('public.test_person')")"
    parent="$(sql -c "select public.test_id($person)")"
    payment="$(sql -f /tmp/race-case.sql -v person="$person" -v adult="$adult")"
    refund="$(sql -c "select (public.begin_payment_refund('PAYMENT', '$payment', 5000, 'Motiv test', '$admin', true)).id")"
    if [ "$first" = settle ]; then
      second=delete_account
      sql -c "create trigger test_hold after update of amount_refunded on public.payments
        for each row execute function public.test_hold()"
    else
      second=settle
      sql -c "create trigger test_hold before update of deleted_at on public.profiles
        for each row execute function public.test_hold()"
    fi
    "$first" &
    running=$!
    wait_for_hold
    "$second"
    wait "$running"
    sql -c "drop trigger if exists test_hold on public.payments; drop trigger if exists test_hold on public.profiles"
    result="$(sql -c "select payment.status || ':' || payment.amount_refunded || ':' || refund.status || ':'
      || enrollment.status || ':' || (profile.deleted_at is not null)
      from public.payment_refunds refund
      join public.payments payment on payment.id = refund.payment_id
      join public.enrollments enrollment on enrollment.id = payment.enrollment_id
      join public.profiles profile on profile.id = '$parent'
      where refund.id = '$refund'")"
    test "$result" = REFUNDED:5000:succeeded:CANCELLED:true
  done
done

for direction in 1 -1; do
  person="$(sql -c "select nextval('public.test_person')")"
  parent="$(sql -c "select public.test_id($person)")"
  sql -f /tmp/race-family.sql -v person="$person" -v direction="$direction"
  sql -c "create trigger test_hold before update of amount_refunded on public.payments
    for each row execute function public.test_hold()"
  sql -c "select public.record_stripe_refund('re_family$person', null, null, null, 10000, 'RON', 'succeeded', null)" >/dev/null &
  running=$!
  wait_for_hold
  delete_account
  wait "$running"
  sql -c "drop trigger test_hold on public.payments"
  test "$(sql -c "select string_agg(payment.status || ':' || refund.status || ':' || enrollment.status, ',')
    from public.payment_refunds refund join public.payments payment on payment.id = refund.payment_id
    join public.enrollments enrollment on enrollment.id = payment.enrollment_id
    where refund.stripe_refund_id = 're_family$person'")" = REFUNDED:succeeded:CANCELLED,REFUNDED:succeeded:CANCELLED
done
echo 'Card refunds settle while the account is deleted'

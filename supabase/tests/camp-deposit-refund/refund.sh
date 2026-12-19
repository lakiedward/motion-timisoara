#!/bin/sh
set -eu

database="$1"
sql() { psql -XAtq -v ON_ERROR_STOP=1 -U supabase_admin -d "$database" "$@"; }
sql -f /tmp/setup.sql
sql -f /tmp/refund.sql
sql -f /tmp/deposit-only.sql
sql -f /tmp/deposit-list.sql
echo 'Partial, full, repeated and direct changes passed for club and coach camps'

service='set local role service_role;'
race() {
  sql -c "begin; set local role authenticated; select public.test_collect($1,'DEPOSIT'); select public.test_collect($1,'BALANCE'); commit" >/dev/null
  sql -c "begin; $service select public.test_refund($1,$2,true); select pg_sleep(2); commit" >/dev/null &
  first=$!
  attempt=0
  until [ "$(sql -c "select count(*) from pg_stat_activity where wait_event='PgSleep'")" = 1 ]; do
    attempt=$((attempt + 1))
    test "$attempt" -lt 100
    sleep 0.05
  done
  sql -c "begin; $service select public.test_refund($1,$3,true); commit" >/dev/null 2>/tmp/refusal &
  second=$!
  wait "$first"
  if wait "$second"; then won=2; else won=1; grep -q 'depășește' /tmp/refusal; fi
  test "$won:$(sql -c "select p.status||':'||p.amount_refunded||':'||e.status||':'||(select sum(r.amount) from payment_refunds r where r.payment_id=p.id)
    from payments p join enrollments e on e.id=p.enrollment_id where p.id=public.test_id(300+$1)")" = "$4"
}
for payment in 5 6; do race "$payment" 12000 12000 '1:REFUNDED:12000:CANCELLED:12000'; done
for payment in 7 8; do race "$payment" 7000 6000 '1:PARTIAL:7000:ACTIVE:7000'; done
for payment in 9 10; do race "$payment" 5000 7000 '2:REFUNDED:12000:CANCELLED:12000'; done
echo 'Concurrent refunds passed'

hold() {
  sql -c "begin; $1; select pg_sleep(2); commit" >/dev/null &
  first=$!
  attempt=0
  until [ "$(sql -c "select count(*) from pg_stat_activity where wait_event='PgSleep'")" = 1 ]; do
    attempt=$((attempt + 1))
    test "$attempt" -lt 100
    sleep 0.05
  done
  if sql -c "begin; $2; commit" >/dev/null 2>/tmp/refusal; then second=passed; else second=refused; fi
  wait "$first"
  ! grep -qi deadlock /tmp/refusal
}
client='set local role authenticated'
state() { sql -c "select public.test_state($1)"; }
organizer() { echo $((3 - $1 % 2)); }
collect() { sql -c "begin; $client; select public.test_collect($1,'DEPOSIT'); commit" >/dev/null; }
for payment in 1 2; do
  collect "$payment"
  hold "$client; select public.test_cancel($payment,$(organizer $payment),'Anulat')" "$client; select public.test_cancel($payment,1)"
  test "$second:$(state $payment)" = passed:CANCELLED:PENDING:0:3000
  hold "$client; select public.test_confirm($payment,$(organizer $payment))" "$client; select public.test_confirm($payment,4)"
  test "$second:$(state $payment)" = passed:CANCELLED:PENDING:3000:0
done
for payment in 3 4; do
  collect "$payment"
  hold "$client; select public.test_cancel($payment,1)" "$client; select public.test_collect($payment,'BALANCE')"
  test "$second:$(state $payment)" = refused:CANCELLED:PENDING:0:0
  hold "$service select public.test_refund($payment,3000,true)" "$service select public.test_refund($payment,3000,true)"
  test "$second:$(state $payment)" = refused:CANCELLED:PENDING:3000:0
done
for payment in 11 12; do
  collect "$payment"
  hold "$client; select public.test_collect($payment,'BALANCE')" "$service select public.test_refund($payment,12000,true)"
  test "$second:$(state $payment)" = passed:CANCELLED:REFUNDED:12000:0
done
echo 'Concurrent cancellations, confirmations, balance and refunds passed'

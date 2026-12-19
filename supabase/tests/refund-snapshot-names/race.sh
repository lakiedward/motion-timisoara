#!/bin/sh
set -eu

database="$1"
sql() { psql -XAtq -v ON_ERROR_STOP=1 -U supabase_admin -d "$database" "$@"; }
hold() {
  sql -c "begin; $1; select pg_sleep(2); commit" >/dev/null &
  first=$!
  attempt=0
  until [ "$(sql -c "select count(*) from pg_stat_activity where wait_event='PgSleep'")" = 1 ]; do
    attempt=$((attempt + 1))
    test "$attempt" -lt 100
    sleep 0.05
  done
  sql -c "begin; $2; commit" >/dev/null
  wait "$first"
}
hold 'select public.test_refund(9)' 'select public.test_delete(9)'
test "$(sql -c 'select public.test_names(9)')" = -/CAMP
hold 'select public.test_delete(10)' 'select public.test_refund(10)'
test "$(sql -c 'select public.test_names(10)')" = -/CAMP

for i in 11 12; do
  if [ "$i" = 11 ]; then settle=100ms; delete=20s; else settle=20s; delete=4s; fi
  if [ "$i" = 11 ]; then
    sql -c "begin; set local deadlock_timeout='$delete'; select 1 from public.profiles where id=public.test_id($i) for update;
      select 1 from public.enrollments where id=public.test_id(300+$i) for update; select pg_sleep(2);
      select public.test_delete($i); commit" >/dev/null 2>/tmp/first &
    other="set local deadlock_timeout='$settle'; select public.test_settle($i)"
  else
    sql -c "begin; set local deadlock_timeout='$settle'; select 1 from public.payment_refunds where payment_id=public.test_id(400+$i) for update;
      select pg_sleep(2); select public.test_settle($i); commit" >/dev/null 2>/tmp/first &
    other="set local deadlock_timeout='$delete'; select public.test_delete($i)"
  fi
  first=$!
  attempt=0
  until [ "$(sql -c "select count(*) from pg_stat_activity where wait_event='PgSleep'")" = 1 ]; do
    attempt=$((attempt + 1))
    test "$attempt" -lt 100
    sleep 0.05
  done
  sql -c "begin; $other; commit" >/dev/null
  wait "$first" || { cat /tmp/first; exit 1; }
  test "$(sql -c "select payment.status || ':' || payment.amount_refunded || ':' || enrollment.status || ':' || (profile.deleted_at is not null)
    from public.payments payment join public.enrollments enrollment on enrollment.id=payment.enrollment_id
    join public.children child on child.id=enrollment.child_id join public.profiles profile on profile.id=child.parent_id
    where payment.id=public.test_id(400+$i)")" = REFUNDED:5000:CANCELLED:true
  test "$(sql -c "select public.test_names($i)")" = -/CAMP
done
echo 'Refunds keep no names after account deletion'

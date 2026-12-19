#!/bin/sh
set -eu

database="$1"
sql() { psql -XAtq -v ON_ERROR_STOP=1 -U supabase_admin -d "$database" "$@"; }
for i in 1 2 3 4 5 6 7 8; do
  if [ "$i" -le 4 ]; then write=100ms; delete=20s; else write=20s; delete=4s; fi
  sql -c "begin; set local deadlock_timeout='$write';
    select 1 from public.enrollments where id=public.test_id(200+$i) for update;
    select pg_sleep(2); select public.test_write($i); commit" >/dev/null 2>/tmp/write &
  first=$!
  attempt=0
  until [ "$(sql -c "select count(*) from pg_stat_activity where wait_event='PgSleep'")" = 1 ]; do
    attempt=$((attempt + 1))
    test "$attempt" -lt 100
    sleep 0.05
  done
  if ! sql -c "begin; set local deadlock_timeout='$delete';
    select set_config('request.jwt.claim.sub', public.test_id($i)::text, true); set local role authenticated;
    select public.delete_my_account(); commit" >/dev/null 2>/tmp/delete; then
    echo "Account deletion $i was stopped:"; cat /tmp/delete; exit 1
  fi
  if ! wait "$first"; then
    echo "Payment or session write $i was stopped:"; cat /tmp/write; exit 1
  fi
  state="$(sql -c "select payment.status || ':' || enrollment.status || ':' || enrollment.remaining_sessions || ':' ||
      (profile.deleted_at is not null) || ':' || (select count(*) from private.notification_inbox where recipient=profile.id)
    from public.payments payment join public.enrollments enrollment on enrollment.id=payment.enrollment_id
    join public.children child on child.id=enrollment.child_id join public.profiles profile on profile.id=child.parent_id
    where payment.id=public.test_id(300+$i)")"
  sessions=0
  if [ $((i % 4)) = 0 ]; then sessions=2; fi
  test "$state" = "SUCCEEDED:CANCELLED:$sessions:true:0" || { echo "Case $i: $state"; exit 1; }
done
echo 'Payments, cash confirmations and sessions survive a simultaneous account deletion'

#!/bin/sh
set -eu

database="$1"
sql() { psql -XAtq -v ON_ERROR_STOP=1 -U supabase_admin -d "$database" "$@"; }
during() {
  sql -c "begin; set local test.hold = '$1'; $2; commit" >/tmp/first 2>&1 &
  first=$!
  attempt=0
  until [ "$(sql -c "select count(*) from pg_stat_activity where wait_event='PgSleep'")" = 1 ]; do
    attempt=$((attempt + 1))
    test "$attempt" -lt 100
    sleep 0.05
  done
  sql -c "begin; $3; commit" >/tmp/second
  wait "$first" || { cat /tmp/first; exit 1; }
}
state() {
  sql -c "select (select deleted_at is not null from public.profiles where id = public.test_id($1)) || ':' ||
    (select count(*) from public.attendance a join public.children c on c.id = a.child_id where c.parent_id = public.test_id($1))"
}

i=1
for way in one bulk parent; do
  during attendance_accounting "select public.test_attend($i, '$way')" "select public.test_delete($i)"
  grep -q '"success": true' /tmp/first
  grep -q anonymized /tmp/second
  if [ "$way" = bulk ]; then marked=2; else marked=1; fi
  test "$(state $i)" = "true:$marked"
  i=$((i + 1))
done
for way in one bulk parent; do
  during enrollments "select public.test_delete($i)" "select public.test_attend($i, '$way')"
  grep -q deleted /tmp/first
  grep -q '"success": false' /tmp/second
  test "$(sql -c "select count(*) from public.attendance a join public.children c on c.id = a.child_id where c.parent_id = public.test_id($i)")" = 0
  i=$((i + 1))
done

if sql -1 -c 'alter table public.payments drop column deposit_paid_at cascade' \
  -f /tmp/migrations/00229_account_deletion_attendance.sql >/dev/null 2>/tmp/refusal; then exit 1; fi
grep -q 'se aplică după 00203' /tmp/refusal
echo 'Attendance and account deletion wait for each other'

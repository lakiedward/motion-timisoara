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
    test "$attempt" -lt 100 || { cat /tmp/first; exit 1; }
    sleep 0.05
  done
  second=0
  sql -c "begin; $3; commit" >/tmp/second 2>&1 || second=$?
  wait "$first" || { cat /tmp/first; exit 1; }
}
expect() {
  grep -q "$2" "/tmp/$1" || { echo "Expected '$2' in $1:"; cat "/tmp/$1"; exit 1; }
}
is() {
  actual="$(sql -c "select $1")"
  test "$actual" = "$2" || { echo "Expected $2, got $actual: $1"; exit 1; }
}
active() {
  is "count(*) from public.enrollments e join public.children c on c.id = e.child_id where c.parent_id = public.test_id($1) and e.status <> 'CANCELLED'" 0
}
marked() {
  is "count(*) from public.activity_attendance a join public.children c on c.id = a.child_id where c.parent_id = public.test_id($1)" "$2"
}
consents() {
  is "(select count(*) from public.child_consent_events where parent_id = public.test_id($1)) + (select count(*) from public.children where parent_id = public.test_id($1) and health_consent_at is not null)" 0
}

during enrollments "select public.test_delete(1)" "select public.test_enroll(1)"
expect first anonymized
expect second 'Doar părinții pot înscrie copii'
active 1
during payments "select public.test_enroll(2)" "select public.test_delete(2)"
expect first 'enrolled 1'
expect second anonymized
active 2

during enrollments "select public.test_delete(3)" "select public.test_attend(3)"
expect first anonymized
expect second NOT_ENROLLED
marked 3 0
during activity_attendance "select public.test_attend(4)" "select public.test_delete(4)"
expect first 'marked 2'
expect second anonymized
marked 4 2

during enrollments "select public.test_delete(5)" "select public.test_consent(5)"
expect first anonymized
expect second 'Doar părintele copilului poate da acordul'
consents 5
during child_consent_events "select public.test_consent(6)" "select public.test_delete(6)"
expect first 'given true'
expect second anonymized
consents 6

if sql -1 -f /tmp/migrations/00230_account_deletion_writes.sql >/dev/null 2>/tmp/refusal; then exit 1; fi
expect refusal 'revizuiește migrația 00230'
echo 'Enrollment, activity attendance and health consent respect the account deletion'

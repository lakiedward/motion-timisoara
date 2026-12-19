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
echo 'Refunds keep no names after account deletion'

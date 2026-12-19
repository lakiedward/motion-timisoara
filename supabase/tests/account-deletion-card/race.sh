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
for i in 1 3 5 6; do
  hold "set local role authenticated; select public.test_delete($i)" "set local role service_role; select public.test_stripe($i)"
  test "$(sql -c "select public.test_state($i)")" = CANCELLED:SUCCEEDED:paid:refund:0
done
for i in 2 4 7; do
  hold "set local role service_role; select public.test_stripe($i)" "set local role authenticated; select public.test_delete($i)"
  sql -c "select public.test_state($i)" | grep -q '^CANCELLED:SUCCEEDED:paid:[01]$'
done
echo 'Account deletion keeps started card payments'

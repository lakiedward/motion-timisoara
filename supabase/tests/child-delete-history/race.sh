#!/bin/sh
set -eu

database="$1"
sql() { psql -XAtq -v ON_ERROR_STOP=1 -U supabase_admin -d "$database" "$@"; }
child="(select public.test_id(100+i) from public.test_cases where kind='COURSE' and label='cash unpaid')"
payment="(select public.test_id(300+i) from public.test_cases where kind='COURSE' and label='cash unpaid')"
sql -c "begin; set local role service_role; select 1 from public.enrollments where child_id=$child for update;
  update public.payments set status='SUCCEEDED', paid_at=now() where id=$payment; select pg_sleep(2); commit" >/dev/null &
first=$!
attempt=0
until [ "$(sql -c "select count(*) from pg_stat_activity where wait_event='PgSleep'")" = 1 ]; do
  attempt=$((attempt + 1))
  test "$attempt" -lt 100
  sleep 0.05
done
if sql -c "begin; set local \"request.jwt.claim.sub\"='c4ca4238-a0b9-2382-0dcc-509a6f75849b'; set local role authenticated;
  delete from public.children where id=$child; commit" >/dev/null 2>/tmp/refusal; then
  echo 'The child was deleted while its payment was being confirmed'
  exit 1
fi
wait "$first"
grep -q 'plăți sau prezențe' /tmp/refusal
test "$(sql -c "select status from public.payments where id=$payment")" = SUCCEEDED
echo 'Child deletion keeps money and history'

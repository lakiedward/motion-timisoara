#!/bin/sh
set -eu
test "$1" = moti_create_test
sql() { psql -XAtq -v ON_ERROR_STOP=1 -U supabase_admin -d moti_create_test "$@"; }
sql -f /tmp/check.sql
sed '/^SET LOCAL ROLE/,$d' /tmp/check.sql >/tmp/setup.sql
echo 'COMMIT;' >>/tmp/setup.sql
sql -f /tmp/setup.sql
key=$(sql -c "select (lpad(to_hex(floor(extract(epoch FROM now())*1000)::bigint),12,'0')||'70008000000000000000')::uuid")
create_course() {
  sql -c "begin; set local role authenticated; select set_config('request.jwt.claim.sub',md5('2')::uuid::text,true);
    select public.moti_create_offer(md5('2')::uuid,'COACH','$key'::uuid,
    '{\"name\":\"Test\",\"kind\":\"course\",\"location\":\"Pool\",\"description\":\"Example\",\"capacity\":8,\"amount\":0,\"sport\":\"Test\",\"weekday\":2,\"startTime\":\"09:00\",\"endTime\":\"10:00\"}');
    select pg_sleep($1); commit"
}
create_course 2 >/tmp/result1 &
pid=$!
n=0
until [ "$(sql -c "select count(*) from pg_stat_activity where datname=current_database() and wait_event='PgSleep'")" = 1 ]; do
  n=$((n+1)); test "$n" -lt 100; sleep 0.05
done
create_course 0 >/tmp/result2
wait "$pid"
cmp /tmp/result1 /tmp/result2
test "$(sql -c 'select count(*) from public.courses where name=$$Test$$')" = 1
echo 'Concurrent course creation passed'

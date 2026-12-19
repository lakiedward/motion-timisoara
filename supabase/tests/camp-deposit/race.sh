#!/bin/sh
set -eu

database="$1"
sql() { psql -XAtq -v ON_ERROR_STOP=1 -U supabase_admin -d "$database" "$@"; }
sql -v race=false -f /tmp/installments.sql
sql -v race=true -f /tmp/installments.sql
id=$(sql -c 'select id from payments where amount=12000')
actor=$(sql -c "select md5('4')::uuid")
for part in DEPOSIT BALANCE; do
  confirm="set local role authenticated; set local request.jwt.claim.sub='$actor'; select public.confirm_camp_installment('$id','$part');"
  sql -c "begin; $confirm select pg_sleep(2); commit" &
  first=$!
  for attempt in $(seq 1 50); do
    if [ "$(sql -c "select count(*) from pg_stat_activity where wait_event='PgSleep' and query like '%$id%'")" = 1 ]; then break; fi
    sleep 0.02
  done
  test "$attempt" -lt 50
  sql -c "begin; $confirm commit" &
  second=$!
  sql -c "select public.apply_enrollment_payment_result('$id','SUCCEEDED',12000,'RON','CASH',null)" 2>/tmp/refusal &
  legacy=$!
  sleep 0.25
  test "$(sql -c "select count(*) from pg_stat_activity where wait_event_type='Lock' and query like '%$id%'")" = 2
  wait "$first"
  wait "$second"
  if wait "$legacy"; then exit 1; fi
  grep -q 'Confirmă separat' /tmp/refusal
done
test "$(sql -c "select count(distinct action)||':'||count(*) from audit_logs where target_entity_id='$id' and action in ('payment.deposit','payment.balance')")" = '2:2'
test "$(sql -c "select status from payments where id='$id'")" = SUCCEEDED
echo 'Installments and concurrent confirmations passed'

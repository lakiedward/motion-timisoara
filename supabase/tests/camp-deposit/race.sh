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

# Two editors started with the same empty offer. Writer B must wait and then fail.
club=$(sql -c "select md5('3')::uuid")
camp=$(sql -c "select md5('21')::uuid")
revision() { sql -c "select deposit_terms_revision from camps where id='$camp'"; }
edit() {
  sql -c "begin; set local role authenticated; set local request.jwt.claim.sub='$club';
    select public.save_camp_offer('$camp',jsonb_build_object('title','$2','slug','camp-test',
      'period_start',current_date+5,'period_end',current_date+7,'allow_cash',true,
      'expected_deposit_terms_revision','$1','deposit_terms',$3),
      md5('11')::uuid,null,12000,'RON',null,'[]','single','[]','{\"amount\":15000}');
    select pg_sleep($4); commit;"
}
old=$(revision)
edit "$old" First "jsonb_build_object('refund','V1')" 3 &
winner=$!
for attempt in $(seq 1 60); do
  if [ "$(sql -c "select count(*) from pg_stat_activity where wait_event='PgSleep' and query like '%$camp%'")" = 1 ]; then break; fi
  sleep 0.03
done
test "$attempt" -lt 60
edit "$old" Lost "'{}'::jsonb" 0 2>/tmp/conflict &
loser=$!
sleep 0.35
test "$(sql -c "select count(*) from pg_stat_activity where wait_event_type='Lock' and query like '%$camp%'")" = 1
wait "$winner"
if wait "$loser"; then exit 1; fi
grep -q CAMP_DEPOSIT_TERMS_CONFLICT /tmp/conflict
test "$(sql -c "select title||':'||(deposit_terms->>'refund') from camps where id='$camp'")" = First:V1
# Reload, reconcile the draft with the winner's text and submit against the new revision.
fresh=$(revision)
test "$old" != "$fresh"
edit "$fresh" Both "jsonb_build_object('refund','V1','depositDue','V2')" 0
test "$(sql -c "select title||':'||(deposit_terms->>'refund')||':'||(deposit_terms->>'depositDue') from camps where id='$camp'")" = Both:V1:V2
echo 'Concurrent edit, stale deletion and explicit reconciliation passed'

stale=$(sql -c 'select gen_random_uuid()')
test "$(sql <<SQL | tail -1
begin;
set local role authenticated;
set local request.jwt.claim.sub='$club';
do \$\$
begin
  begin
    perform public.save_camp_offer('$camp',jsonb_build_object('title','Stale','slug','camp-test',
      'period_start',current_date+5,'period_end',current_date+7,'allow_cash',true,
      'expected_deposit_terms_revision','$stale','deposit_terms','{}'::jsonb),
      md5('11')::uuid,null,12000,'RON',null,'[]','single','[]','{"amount":15000}');
    raise exception 'stale edit was accepted';
  exception when sqlstate 'PT409' then null;
  end;
  if coalesce(current_setting('motion.camp_terms_expected',true),'')<>'' then raise exception 'setting leaked after a refusal'; end if;
  perform set_config('motion.camp_terms_expected','$stale',true);
  perform public.save_camp_offer('$camp',jsonb_build_object('title','Plain','slug','camp-test',
    'period_start',current_date+5,'period_end',current_date+7,'allow_cash',true),
    md5('11')::uuid,null,12000,'RON',null,'[]','single','[]','{"amount":15000}');
  if current_setting('motion.camp_terms_expected',true)<>'' then raise exception 'setting leaked after a save'; end if;
end \$\$;
select title||':'||(deposit_terms->>'refund') from public.camps where id='$camp';
rollback;
SQL
)" = Plain:V1
echo 'The expected revision never outlives one save'

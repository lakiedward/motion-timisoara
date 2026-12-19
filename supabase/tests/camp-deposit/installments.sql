-- Synthetic accounts. Enable all triggers before exercising the event producers.
BEGIN;
CREATE FUNCTION pg_temp.u(i int) RETURNS uuid LANGUAGE sql AS $$ SELECT md5(i::text)::uuid $$;
SET LOCAL session_replication_role=replica;
INSERT INTO auth.users(id,email) SELECT pg_temp.u(i),i||'@local.test' FROM generate_series(1,5)i;
INSERT INTO public.profiles(id,email,name,role,enabled)
SELECT md5(i::text)::uuid,i||'@local.test','Test',r,true
FROM unnest(ARRAY['PARENT','COACH','CLUB','ADMIN','PARENT']) WITH ORDINALITY t(r,i);
INSERT INTO public.children(id,parent_id,name,birth_date) VALUES(pg_temp.u(6),pg_temp.u(1),'Test','2018-01-01');
INSERT INTO public.coach_profiles(id,user_id) VALUES(pg_temp.u(7),pg_temp.u(2));
INSERT INTO public.clubs(id,name,owner_user_id,approved_at) VALUES(pg_temp.u(11),'Test',pg_temp.u(3),now());
INSERT INTO public.club_coaches(club_id,coach_profile_id,is_head) VALUES(pg_temp.u(11),pg_temp.u(7),false);
INSERT INTO public.sports(id,code,name) VALUES(pg_temp.u(9),'FIXTURE','Test');
INSERT INTO public.locations(id,name,type) VALUES(pg_temp.u(10),'Test','POOL');
INSERT INTO public.camps(id,title,slug,period_start,period_end,club_id)
VALUES(pg_temp.u(21),'C','camp-test',current_date+5,current_date+7,pg_temp.u(11));
INSERT INTO public.camp_coaches(camp_id,coach_profile_id,status) VALUES(pg_temp.u(21),pg_temp.u(7),'accepted');
SET LOCAL session_replication_role=origin;

CREATE FUNCTION pg_temp.login(i int) RETURNS void LANGUAGE sql AS $$
 SELECT set_config('request.jwt.claim.sub',pg_temp.u(i)::text,true)
$$;
SELECT pg_temp.login(3);
CREATE FUNCTION pg_temp.save_offer(extra jsonb, adult int DEFAULT 15000) RETURNS void LANGUAGE sql AS $$
 SELECT public.save_camp_offer(pg_temp.u(21),jsonb_build_object('title','C','slug','camp-test',
   'period_start',current_date+5,'period_end',current_date+7,'allow_cash',true)||extra,
   pg_temp.u(11),null,12000,'RON',null,'[]','single','[]',jsonb_build_object('amount',adult))
$$;
SET LOCAL ROLE authenticated;
SELECT pg_temp.save_offer('{"deposit_mode":"FIXED","deposit_value":3000}');
SELECT pg_temp.save_offer('{}');
SET CONSTRAINTS ALL IMMEDIATE;
DO $$ BEGIN
  ASSERT (SELECT deposit_value=3000 FROM public.camps WHERE id=pg_temp.u(21));
  BEGIN
    PERFORM pg_temp.save_offer('{}',2500);
    RAISE EXCEPTION 'adult price not checked';
  EXCEPTION WHEN check_violation THEN NULL; END;
  BEGIN
    PERFORM pg_temp.save_offer('{"deposit_mode":"FIXED","deposit_value":12000}');
    RAISE EXCEPTION 'child price not checked';
  EXCEPTION WHEN check_violation THEN NULL; END;
END $$;
RESET ROLE;
SET CONSTRAINTS ALL DEFERRED;
CREATE FUNCTION pg_temp.quote(adult boolean) RETURNS jsonb LANGUAGE sql AS $$
 WITH q AS (SELECT CASE WHEN adult THEN 15000 ELSE 12000 END AS n,
   CASE WHEN adult THEN jsonb_build_object('adultProfileId',pg_temp.u(1),'childId',null)
        ELSE jsonb_build_object('childId',pg_temp.u(6)) END AS participant)
 SELECT participant||jsonb_build_object('amount',n,'currency','RON','priceVersion',repeat('a',64),
   'depositMode','FIXED','depositValue',3000,
   'snapshot',participant||jsonb_build_object('schemaVersion',1,'kind','CAMP','entityId',pg_temp.u(21),
    'sourceUnitAmount',n,'sourceCurrency','RON','quantity',1,'eurRonRateMicros',null,
    'amount',n,'currency','RON','priceVersion',repeat('a',64))) FROM q
$$;
CREATE FUNCTION pg_temp.edit_terms(extra jsonb) RETURNS void LANGUAGE sql AS $$
 SELECT pg_temp.save_offer(extra||jsonb_build_object('expected_deposit_terms_revision',
  (SELECT deposit_terms_revision FROM camps WHERE id=pg_temp.u(21))))
$$;
SAVEPOINT conditions;
SET LOCAL ROLE authenticated;
DO $$ DECLARE empty_revision uuid; off_revision uuid; before_edit public.camps; draft jsonb; BEGIN
 SELECT deposit_terms_revision INTO STRICT empty_revision FROM camps WHERE id=pg_temp.u(21);
 PERFORM pg_temp.edit_terms('{"deposit_terms":{"refund":"Kept"}}');
 PERFORM pg_temp.save_offer('{"deposit_mode":"OFF","deposit_value":0}');
 SELECT * INTO STRICT before_edit FROM camps WHERE id=pg_temp.u(21);
 off_revision:=before_edit.deposit_terms_revision;
 ASSERT off_revision<>empty_revision AND before_edit.deposit_terms_version IS NULL AND before_edit.deposit_terms->>'refund'='Kept';
 FOREACH draft IN ARRAY ARRAY[
   '{}'::jsonb, '{"expected_deposit_terms_revision":null}'::jsonb,
   jsonb_build_object('expected_deposit_terms_revision',empty_revision)
 ] LOOP
   BEGIN
     PERFORM pg_temp.save_offer(draft||'{"deposit_terms":{},"title":"Lost","deposit_mode":"FIXED","deposit_value":500}'::jsonb,11000);
     RAISE EXCEPTION 'missing or stale token accepted';
   EXCEPTION WHEN SQLSTATE 'PT409' THEN ASSERT SQLERRM='CAMP_DEPOSIT_TERMS_CONFLICT'; END;
 END LOOP;
 ASSERT (SELECT c IS NOT DISTINCT FROM before_edit FROM camps c WHERE id=pg_temp.u(21));
 BEGIN
   UPDATE camps SET deposit_terms='{}' WHERE id=pg_temp.u(21);
   RAISE EXCEPTION 'direct edit bypass';
 EXCEPTION WHEN SQLSTATE 'PT409' THEN NULL; END;
 PERFORM pg_temp.edit_terms('{"deposit_terms":{"refund":"New"}}');
 BEGIN
   PERFORM pg_temp.save_offer(jsonb_build_object('expected_deposit_terms_revision',off_revision,'deposit_terms','{"refund":"Lost"}'::jsonb));
   RAISE EXCEPTION 'stale OFF edit';
 EXCEPTION WHEN SQLSTATE 'PT409' THEN NULL; END;
 PERFORM pg_temp.save_offer('{"deposit_mode":"FIXED","deposit_value":3000}');
 ASSERT EXISTS(SELECT FROM camps WHERE id=pg_temp.u(21) AND deposit_terms->>'refund'='New' AND deposit_terms_version IS NOT NULL);
 PERFORM pg_temp.edit_terms('{"deposit_terms":{}}');
 ASSERT EXISTS(SELECT FROM camps WHERE id=pg_temp.u(21) AND deposit_terms='{}' AND deposit_terms_revision<>empty_revision);
 PERFORM public.save_camp_offer(pg_temp.u(22),jsonb_build_object('title','New','slug','new-camp','period_start',current_date+5,
  'period_end',current_date+7,'allow_cash',true,'deposit_mode','FIXED','deposit_value',3000,
  'deposit_terms',jsonb_build_object('refund','Created')),pg_temp.u(11),null,12000,'RON',null,'[]','single','[]','{"amount":15000}');
 ASSERT EXISTS(SELECT FROM camps WHERE id=pg_temp.u(22) AND deposit_terms->>'refund'='Created');
END $$;
\echo 'Create, omitted, OFF, stale, empty and direct updates passed'

SELECT pg_temp.edit_terms('{"deposit_terms":{"depositDue":"Prima zi","balanceDue":"La sosire","nonpayment":"Contact","refund":"Cerere","cancellation":"Cerere"}}');
SELECT pg_temp.save_offer('{}');
DO $$ BEGIN
  ASSERT (SELECT length(deposit_terms_version)=64 AND deposit_terms->>'refund'='Cerere' FROM camps WHERE id=pg_temp.u(21));
  BEGIN
    PERFORM pg_temp.edit_terms('{"deposit_terms":{"unknown":true}}');
    RAISE EXCEPTION 'invalid key';
  EXCEPTION WHEN check_violation THEN NULL; END;
END $$;
RESET ROLE;
SET LOCAL ROLE service_role;
DO $$ DECLARE version text; BEGIN
 SELECT deposit_terms_version INTO version FROM camps WHERE id=pg_temp.u(21);
 BEGIN
  PERFORM public.save_enrollment_batch(pg_temp.u(1),'CAMP',pg_temp.u(21),'CASH',jsonb_build_array(pg_temp.quote(false)));
  RAISE EXCEPTION 'accepted stale conditions';
 EXCEPTION WHEN check_violation THEN ASSERT SQLERRM LIKE 'Avansul%'; END;
 PERFORM public.save_enrollment_batch(pg_temp.u(1),'CAMP',pg_temp.u(21),'CASH',
   jsonb_build_array(pg_temp.quote(false)||jsonb_build_object('depositTermsVersion',version)));
END $$;
RESET ROLE;
SET LOCAL ROLE authenticated;
SELECT pg_temp.edit_terms('{"deposit_terms":{}}');
RESET ROLE;
DO $$ BEGIN
 ASSERT EXISTS(SELECT FROM camps WHERE id=pg_temp.u(21) AND deposit_terms_version IS NULL);
 ASSERT EXISTS(SELECT FROM payments WHERE deposit_terms->>'refund'='Cerere' AND length(deposit_terms_version)=64);
 BEGIN
  UPDATE payments SET deposit_terms='{}';
  RAISE EXCEPTION 'snapshot mutable';
 EXCEPTION WHEN check_violation THEN NULL; END;
END $$;
ROLLBACK TO conditions;
SET LOCAL ROLE service_role;
DO $$ BEGIN
  BEGIN
    PERFORM public.save_enrollment_batch(pg_temp.u(1),'CAMP',pg_temp.u(21),'CASH',
      jsonb_build_array(pg_temp.quote(false)-'depositMode'));
    RAISE EXCEPTION 'stale quote';
  EXCEPTION WHEN check_violation THEN NULL; END;
  BEGIN
    PERFORM public.save_enrollment_batch(pg_temp.u(1),'CAMP',pg_temp.u(21),'CARD',jsonb_build_array(pg_temp.quote(false)));
    RAISE EXCEPTION 'card enabled';
  EXCEPTION WHEN check_violation THEN NULL; END;
END $$;
SELECT public.save_enrollment_batch(pg_temp.u(1),'CAMP',pg_temp.u(21),'CASH',
  jsonb_build_array(pg_temp.quote(false),pg_temp.quote(true)));
RESET ROLE;
SET CONSTRAINTS ALL IMMEDIATE;

UPDATE public.camps SET deposit_mode='PERCENT',deposit_value=25 WHERE id=pg_temp.u(21);
DO $$ DECLARE c public.camps; BEGIN
 SELECT * INTO c FROM public.camps WHERE id=pg_temp.u(21);
 ASSERT private.camp_deposit(c,0)=0;
 ASSERT private.camp_deposit(c,10002)=2501;
 c.currency:='EUR'; c.eur_ron_rate_micros:=5123456;
 ASSERT private.camp_deposit(c,10002)=12814;
 ASSERT (SELECT count(*)=2 FROM public.payments WHERE deposit_amount=3000);
END $$;
CREATE FUNCTION pg_temp.block_full(pid uuid) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
 PERFORM public.apply_enrollment_payment_result(pid,'SUCCEEDED',12000,'RON','CASH',null);
 RAISE EXCEPTION 'full payment accepted';
EXCEPTION WHEN check_violation THEN ASSERT SQLERRM LIKE 'Confirmă separat%'; END $$;
\if :race
COMMIT;
\quit
\endif
SELECT id AS child_payment FROM public.payments WHERE amount=12000 \gset
SELECT id AS adult_payment FROM public.payments WHERE amount=15000 \gset
SELECT set_config('test.pid',:'child_payment',true);
ALTER TABLE auth.users ADD COLUMN IF NOT EXISTS phone text, ADD COLUMN IF NOT EXISTS updated_at timestamptz;
SAVEPOINT deletion;
SELECT pg_temp.login(1);
SET LOCAL ROLE authenticated;
SELECT public.delete_my_account();
RESET ROLE;
DO $$ BEGIN ASSERT NOT EXISTS(SELECT FROM public.payments WHERE status='PENDING'); END $$;
ROLLBACK TO deletion;

SAVEPOINT paid_deletion;
SELECT pg_temp.login(3);
SET LOCAL ROLE authenticated;
SELECT public.confirm_camp_installment(:'child_payment','DEPOSIT');
SELECT pg_temp.login(1);
SELECT public.delete_my_account();
RESET ROLE;
DO $$ BEGIN
 ASSERT EXISTS(SELECT FROM public.profiles WHERE id=pg_temp.u(1) AND deleted_at IS NOT NULL);
 ASSERT (SELECT count(*)=2 FROM public.payments WHERE status='FAILED');
 ASSERT (SELECT count(*)=1 FROM public.payments WHERE deposit_paid_at IS NOT NULL AND deposit_amount=3000);
 ASSERT (SELECT count(*)=2 FROM public.enrollments WHERE status='CANCELLED');
END $$;
ROLLBACK TO paid_deletion;
SELECT pg_temp.block_full(:'child_payment');
SET LOCAL ROLE authenticated;
SELECT pg_temp.login(2);
DO $$ BEGIN
 PERFORM public.confirm_camp_installment(current_setting('test.pid')::uuid,'DEPOSIT');
 RAISE EXCEPTION 'guest coach allowed';
EXCEPTION WHEN insufficient_privilege THEN NULL; END $$;
SELECT pg_temp.login(4);
DO $$ BEGIN
 PERFORM public.confirm_camp_installment(current_setting('test.pid')::uuid,'BALANCE');
 RAISE EXCEPTION 'balance before deposit';
EXCEPTION WHEN check_violation THEN NULL; END $$;
DO $$ BEGIN ASSERT NOT EXISTS(SELECT FROM public.admin_audit_log() WHERE entity_id=current_setting('test.pid')::uuid); END $$;
SELECT public.confirm_camp_installment(:'child_payment','DEPOSIT');
SELECT public.confirm_camp_installment(:'child_payment','DEPOSIT');
DO $$ BEGIN
 ASSERT EXISTS(SELECT FROM public.get_admin_payments(now()-interval '1 day',now()+interval '1 day')
   WHERE id=current_setting('test.pid')::uuid AND deposit_paid_at IS NOT NULL AND collected_amount=3000 AND balance_amount=9000 AND status='PENDING');
 ASSERT EXISTS(SELECT FROM public.get_cash_payments() WHERE payment_id=current_setting('test.pid')::uuid AND balance_amount=9000);
END $$;
RESET ROLE;
SELECT pg_temp.block_full(:'child_payment');
SET LOCAL ROLE authenticated;
SELECT public.confirm_camp_installment(:'child_payment','BALANCE');
SELECT public.confirm_camp_installment(:'child_payment','BALANCE');
DO $$ BEGIN
 ASSERT EXISTS(SELECT FROM public.get_cash_payments() WHERE payment_id=current_setting('test.pid')::uuid
   AND status='SUCCEEDED' AND balance_amount=0 AND collected_amount=12000);
 ASSERT (SELECT count(*)=2 AND count(*) FILTER(WHERE action='payment.deposit' AND details->>'amount'='3000')=1
   AND count(*) FILTER(WHERE action='payment.balance' AND details->>'amount'='9000')=1
   FROM public.admin_audit_log() WHERE entity_id=current_setting('test.pid')::uuid AND actor_user_id=pg_temp.u(4));
END $$;
SELECT pg_temp.login(3);
SELECT public.confirm_camp_installment(:'adult_payment','DEPOSIT');
SELECT public.confirm_camp_installment(:'adult_payment','BALANCE');
RESET ROLE;
DO $$ BEGIN ASSERT (SELECT count(*)=2 FROM public.enrollments WHERE status='ACTIVE'); END $$;
SET CONSTRAINTS ALL DEFERRED;
UPDATE public.camps SET club_id=null,coach_id=pg_temp.u(2),price=0,pricing_mode='by_age',
 deposit_mode='FIXED',deposit_value=3000 WHERE id=pg_temp.u(21);
INSERT INTO public.camp_age_prices(camp_id,age_from,age_to,amount,components)
VALUES(pg_temp.u(21),0,4,0,'[{"name":"Free","amount":0}]'),
      (pg_temp.u(21),5,25,12000,'[{"name":"Paid","amount":12000}]');
SET CONSTRAINTS ALL IMMEDIATE;
DO $$ BEGIN
 UPDATE public.camp_age_prices SET amount=2999,components='[{"name":"Paid","amount":2999}]'
 WHERE camp_id=pg_temp.u(21) AND age_from=5;
 RAISE EXCEPTION 'age price not validated';
EXCEPTION WHEN check_violation THEN ASSERT SQLERRM LIKE 'Avansul%'; END $$;
INSERT INTO public.children(id,parent_id,name,birth_date) VALUES(pg_temp.u(31),pg_temp.u(1),'Participant','2018-01-01');
SELECT public.save_enrollment_batch(pg_temp.u(1),'CAMP',pg_temp.u(21),'CASH',
 jsonb_build_array(replace(pg_temp.quote(false)::text,pg_temp.u(6)::text,pg_temp.u(31)::text)::jsonb));
SELECT id AS coach_payment FROM public.payments WHERE status='PENDING' \gset
SELECT pg_temp.login(2);
SET LOCAL ROLE authenticated;
SELECT public.confirm_camp_installment(:'coach_payment','DEPOSIT');
SELECT public.confirm_camp_installment(:'coach_payment','BALANCE');
RESET ROLE;
DO $$ BEGIN ASSERT (SELECT count(*)=3 FROM public.enrollments WHERE status='ACTIVE'); END $$;
ROLLBACK;

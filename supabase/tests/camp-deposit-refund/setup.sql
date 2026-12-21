BEGIN;
ALTER TABLE auth.users ADD COLUMN IF NOT EXISTS phone TEXT;
CREATE FUNCTION public.test_id(i int) RETURNS uuid LANGUAGE sql IMMUTABLE AS $$ SELECT md5(i::text)::uuid $$;
SET LOCAL session_replication_role=replica;
INSERT INTO auth.users(id,email) SELECT public.test_id(i),i||'@local.test' FROM generate_series(1,4)i;
INSERT INTO public.profiles(id,email,name,role,enabled)
SELECT public.test_id(i::int),i||'@local.test','Test',r,true
FROM unnest(ARRAY['PARENT','COACH','CLUB','ADMIN']) WITH ORDINALITY t(r,i);
INSERT INTO public.coach_profiles(id,user_id) VALUES(public.test_id(7),public.test_id(2));
INSERT INTO public.clubs(id,name,owner_user_id,approved_at) VALUES(public.test_id(11),'Test',public.test_id(3),now());
INSERT INTO public.camps(id,title,slug,period_start,period_end,club_id,coach_id,price,currency,pricing_mode,allow_cash,deposit_mode,deposit_value)
VALUES(public.test_id(21),'Club','camp-club',current_date+5,current_date+7,public.test_id(11),null,12000,'RON','single',true,'FIXED',3000),
  (public.test_id(22),'Coach','camp-coach',current_date+5,current_date+7,null,public.test_id(2),12000,'RON','single',true,'PERCENT',25);
INSERT INTO public.children(id,parent_id,name,birth_date)
SELECT public.test_id(100+i),public.test_id(1),'Test','2018-01-01' FROM generate_series(1,12)i;
INSERT INTO public.enrollments(id,kind,entity_id,child_id,status)
SELECT public.test_id(200+i),'CAMP',public.test_id(21+i%2),public.test_id(100+i),'PENDING' FROM generate_series(1,12)i;
SET LOCAL session_replication_role=origin;
INSERT INTO public.payments(id,enrollment_id,method,amount,currency,status,pricing_snapshot)
SELECT public.test_id(300+i),public.test_id(200+i),'CASH',12000,'RON','PENDING',
  jsonb_build_object('schemaVersion',1,'kind','CAMP','entityId',public.test_id(21+i%2),'childId',public.test_id(100+i),
    'sourceUnitAmount',12000,'sourceCurrency','RON','quantity',1,'eurRonRateMicros',null,
    'amount',12000,'currency','RON','priceVersion',repeat('a',64)) FROM generate_series(1,12)i;
DO $$ BEGIN ASSERT (SELECT count(*)=12 FROM public.payments WHERE deposit_amount=3000); END $$;

CREATE FUNCTION public.test_collect(i int,part text) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  PERFORM set_config('request.jwt.claim.sub',public.test_id(3-i%2)::text,true);
  PERFORM public.confirm_camp_installment(public.test_id(300+i),part);
END $$;
CREATE FUNCTION public.test_refund(i int,amount bigint,cancel boolean) RETURNS void LANGUAGE sql AS $$
  SELECT public.begin_payment_refund('PAYMENT',public.test_id(300+i),amount,'Renunțare',public.test_id(4),cancel)
$$;
CREATE FUNCTION public.test_refused(statement text,state text) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  EXECUTE statement;
  RAISE EXCEPTION 'accepted: %',statement USING ERRCODE='P0004';
EXCEPTION WHEN OTHERS THEN
  IF SQLSTATE<>state THEN RAISE; END IF;
END $$;
GRANT EXECUTE ON FUNCTION public.test_id(int),public.test_collect(int,text),public.test_refund(int,bigint,boolean),
  public.test_refused(text,text) TO authenticated,service_role;
COMMIT;

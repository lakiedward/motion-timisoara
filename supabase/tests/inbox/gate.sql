BEGIN;
DO $$ BEGIN IF current_database()<>'inbox_test' THEN RAISE EXCEPTION 'Isolated tests only'; END IF; END $$;
CREATE FUNCTION pg_temp.u(i int) RETURNS uuid LANGUAGE sql AS $$ SELECT md5(i::text)::uuid $$;
SET LOCAL session_replication_role=replica;
INSERT INTO auth.users(id,email) SELECT pg_temp.u(i),i||'@local.test' FROM generate_series(1,5)i;
INSERT INTO public.profiles(id,email,name,role,enabled)
SELECT md5(i::text)::uuid,i||'@local.test','Test',r,true
FROM unnest(ARRAY['PARENT','COACH','CLUB','ADMIN','PARENT']) WITH ORDINALITY t(r,i);
SET LOCAL session_replication_role=origin;
INSERT INTO auth.sessions(id,user_id) SELECT pg_temp.u(i+10),pg_temp.u(i) FROM generate_series(1,5)i;
DO $$
DECLARE a uuid:=pg_temp.u(1); browser uuid:=pg_temp.u(22); item uuid; ev uuid; lease uuid:=gen_random_uuid(); delivery uuid; platform_name text;
 token text:='{"endpoint":"https://fcm.googleapis.com/test/1","keys":{"auth":"'||repeat('a',22)||'","p256dh":"'||repeat('b',87)||'"}}';
BEGIN
 PERFORM set_config('request.jwt.claim.sub',a::text,true);
 PERFORM set_config('request.jwt.claims',jsonb_build_object('session_id',pg_temp.u(11))::text,true);
 ASSERT NOT public.web_push_enabled();
 ASSERT NOT has_function_privilege('anon','public.web_push_enabled()','EXECUTE');
 ASSERT NOT has_function_privilege('authenticated','private.web_push_open()','EXECUTE');
 PERFORM public.set_my_push_enabled(true);
 PERFORM public.register_push_device(pg_temp.u(30),pg_temp.u(31),repeat('a',40),'android');
 ASSERT (SELECT private.push_device_current(d) FROM public.push_devices d WHERE d.platform='android');
 -- Simulate a pre-existing, otherwise eligible browser and an outstanding lease.
 SET LOCAL session_replication_role=replica;
 INSERT INTO public.push_devices(id,user_id,session_id,installation_id,token,platform,consent_role,consent_version)
 VALUES(browser,a,pg_temp.u(11),pg_temp.u(32),token,'web','PARENT','web-inbox-v1');
 SET LOCAL session_replication_role=origin;
 FOREACH platform_name IN ARRAY ARRAY['web','web-inbox-v1'] LOOP
  BEGIN
   PERFORM public.register_push_device(pg_temp.u(32),browser,token,platform_name);
   RAISE EXCEPTION 'registration bypass';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 END LOOP;
 BEGIN
   PERFORM public.register_push_device(pg_temp.u(37),pg_temp.u(38),token,'web-inbox-v1');
   RAISE EXCEPTION 'new activation bypass';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 PERFORM private.notify_account(a,'PARENT','schedule','one');
 ASSERT public.notification_unread_count()=1;
 ASSERT NOT EXISTS(SELECT FROM private.push_events WHERE source_type='inbox');
 SELECT id INTO STRICT item FROM private.notification_inbox WHERE recipient=a;
 INSERT INTO private.push_events(source_type,source_id) VALUES('inbox',item) RETURNING id INTO ev;
 ASSERT public.claim_push_deliveries(20)='[]'::jsonb;
 INSERT INTO private.push_deliveries(event_id,user_id,binding_id,state,lease_id,lease_until)
 VALUES(ev,a,browser,'sending',lease,now()+interval '1 minute') RETURNING id INTO delivery;
 ASSERT public.prepare_push_delivery(delivery,lease) IS NULL;
 PERFORM public.revoke_push_device(browser);
 ASSERT (SELECT d.token LIKE 'revoked:%' FROM public.push_devices d WHERE id=browser);
 ASSERT (SELECT private.push_device_current(d) FROM public.push_devices d WHERE d.platform='android');
 PERFORM public.set_my_push_enabled(false);
 ASSERT public.notification_unread_count()=1;
END $$;
ROLLBACK;

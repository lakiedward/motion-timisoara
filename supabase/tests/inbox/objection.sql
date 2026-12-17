BEGIN;
DO $$ BEGIN IF current_database()<>'inbox_test' THEN RAISE EXCEPTION 'Isolated tests only'; END IF; END $$;
CREATE OR REPLACE FUNCTION private.web_push_open() RETURNS boolean
LANGUAGE sql STABLE SET search_path='' AS $$ SELECT true $$;
CREATE FUNCTION pg_temp.u(i int) RETURNS uuid LANGUAGE sql AS $$ SELECT md5(i::text)::uuid $$;
SET LOCAL session_replication_role=replica;
INSERT INTO auth.users(id,email) SELECT pg_temp.u(i),i||'@local.test' FROM generate_series(1,5)i;
INSERT INTO public.profiles(id,email,name,role,enabled)
SELECT md5(i::text)::uuid,i||'@local.test','Test',r,true
FROM unnest(ARRAY['PARENT','COACH','CLUB','ADMIN','PARENT']) WITH ORDINALITY t(r,i);
SET LOCAL session_replication_role=origin;
INSERT INTO auth.sessions(id,user_id) SELECT pg_temp.u(i+10),pg_temp.u(i) FROM generate_series(1,5)i;
DO $$
DECLARE a uuid:=pg_temp.u(1); b uuid:=pg_temp.u(5); old_id uuid; lease uuid; delivery uuid;
BEGIN
 ASSERT NOT has_function_privilege('authenticated','private.apply_history_objection(uuid)','EXECUTE');
 ASSERT NOT has_table_privilege('anon','private.notification_objections','SELECT');
 INSERT INTO public.push_preferences(user_id,enabled) VALUES(a,true),(b,true);
 INSERT INTO public.push_devices(id,user_id,session_id,installation_id,token,platform,consent_role,consent_version)
 SELECT pg_temp.u(i+20),pg_temp.u(i),pg_temp.u(i+10),pg_temp.u(i+30),repeat(i::text,30),'web','PARENT','web-inbox-v1'
 FROM unnest(array[1,5]) i;
 INSERT INTO private.push_events(source_type,source_id) VALUES('course',pg_temp.u(99));
 PERFORM private.notify_account(id,role,'schedule','one') FROM public.profiles WHERE id IN (a,b);
 SELECT id INTO STRICT old_id FROM private.notification_inbox WHERE recipient=a;
 PERFORM public.claim_push_deliveries(20);
 SELECT id,lease_id INTO STRICT delivery,lease FROM private.push_deliveries WHERE user_id=a;
 PERFORM private.apply_history_objection(a);
 PERFORM private.apply_history_objection(a);
 PERFORM set_config('request.jwt.claim.sub',a::text,true);
 ASSERT NOT public.web_push_enabled();
 PERFORM set_config('request.jwt.claim.sub',b::text,true);
 ASSERT public.web_push_enabled();
 ASSERT public.prepare_push_delivery(delivery,lease) IS NULL;
 ASSERT NOT EXISTS(SELECT FROM private.push_deliveries WHERE user_id=a);
 ASSERT NOT EXISTS(SELECT FROM private.push_events WHERE source_id=old_id);
 ASSERT EXISTS(SELECT FROM private.push_events WHERE source_id=pg_temp.u(99));
 ASSERT EXISTS(SELECT FROM private.push_deliveries WHERE user_id=b);
 ASSERT EXISTS(SELECT FROM public.push_preferences WHERE user_id=a AND enabled);
 ASSERT EXISTS(SELECT FROM public.push_devices WHERE user_id=a AND token LIKE 'revoked:%');
 BEGIN
   INSERT INTO public.push_devices(id,user_id,session_id,installation_id,token,platform)
   VALUES(pg_temp.u(60),a,pg_temp.u(11),pg_temp.u(61),repeat('x',32),'web');
   RAISE EXCEPTION 'unexpected binding';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 UPDATE public.profiles SET role='COACH' WHERE id=a;
 PERFORM private.notify_account(a,'COACH','review','later');
 ASSERT NOT EXISTS(SELECT FROM private.notification_inbox WHERE recipient=a);
 UPDATE public.profiles SET role='PARENT' WHERE id=a;
 PERFORM private.notify_account(a,'PARENT','schedule','later');
 INSERT INTO private.notification_inbox(recipient,audience,kind,event_key)
 SELECT id,role,'announcement','import' FROM public.profiles WHERE id IN (a,b);
 ASSERT NOT EXISTS(SELECT FROM private.notification_inbox WHERE recipient=a);
 ASSERT (SELECT count(*) FROM private.notification_inbox WHERE recipient=b)=2;
 UPDATE public.profiles SET deleted_at=now() WHERE id=a;
 ASSERT NOT EXISTS(SELECT FROM private.notification_objections WHERE recipient=a);
END $$;
ROLLBACK;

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
DECLARE token text; claims jsonb; row_data jsonb; msg jsonb; i int;
BEGIN
 FOR i IN 1..5 LOOP
   PERFORM set_config('request.jwt.claim.sub',pg_temp.u(i)::text,true);
   PERFORM set_config('request.jwt.claims',jsonb_build_object('session_id',pg_temp.u(i+10))::text,true);
   token:='{"endpoint":"https://fcm.googleapis.com/test/'||i||'","keys":{"auth":"'||repeat('a',22)||'","p256dh":"'||repeat('b',87)||'"}}';
   ASSERT public.get_my_push_preferences()='{"enabled":false}'::jsonb;
   BEGIN
     PERFORM public.register_push_device(pg_temp.u(i+20),pg_temp.u(i+30),token,'web');
     RAISE EXCEPTION 'registered without consent';
   EXCEPTION WHEN insufficient_privilege THEN NULL; END;
   IF i=5 THEN CONTINUE; END IF;
   PERFORM public.set_my_push_enabled(true);
   BEGIN
     PERFORM public.register_push_device(pg_temp.u(i+20),pg_temp.u(i+30),token,'web');
     RAISE EXCEPTION 'legacy consent accepted';
   EXCEPTION WHEN insufficient_privilege THEN NULL; END;
   PERFORM public.register_push_device(pg_temp.u(i+20),pg_temp.u(i+30),token,'web-inbox-v1');
   PERFORM public.register_push_device(pg_temp.u(i+20),pg_temp.u(i+30),token,'web');
 END LOOP;
 PERFORM private.notify_account(id,role,'enrollment','test') FROM public.profiles;
 claims:=public.claim_push_deliveries(20);
 ASSERT jsonb_array_length(claims)=4;
 ASSERT public.claim_push_deliveries(20)='[]'::jsonb;
 PERFORM set_config('request.jwt.claim.sub',pg_temp.u(2)::text,true);
 PERFORM set_config('request.jwt.claims',jsonb_build_object('session_id',pg_temp.u(12))::text,true);
 PERFORM public.set_my_push_enabled(false);
 DELETE FROM auth.sessions WHERE id=pg_temp.u(13);
 FOR row_data IN SELECT value FROM jsonb_array_elements(claims) LOOP
   msg:=public.prepare_push_delivery((row_data->>'deliveryId')::uuid,(row_data->>'leaseId')::uuid);
   IF EXISTS(SELECT FROM private.push_deliveries WHERE id=(row_data->>'deliveryId')::uuid
             AND user_id IN (pg_temp.u(2),pg_temp.u(3))) THEN
     ASSERT msg IS NULL;
   ELSE
     ASSERT msg->'data'->>'body'='Ai o notificare nouă în Motion';
     ASSERT msg->'data'->>'path'='/account/notifications';
     ASSERT msg->'data'->>'kind'='inbox';
   END IF;
 END LOOP;
 ASSERT public.notification_unread_count()=1;
 UPDATE public.profiles SET role='COACH' WHERE id=pg_temp.u(1);
 ASSERT (SELECT count(*) FROM public.push_devices d WHERE revoked_at IS NOT NULL AND d.token LIKE 'revoked:%' AND user_id IN (pg_temp.u(1),pg_temp.u(2)))=2;
END $$;
ROLLBACK;

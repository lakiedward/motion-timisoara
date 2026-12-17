-- Isolated replay does not run GoTrue. Model only the columns read by the gate.
BEGIN;
CREATE TABLE auth.oauth_consents (
  id uuid PRIMARY KEY, user_id uuid, client_id uuid, granted_at timestamptz, revoked_at timestamptz
);
SET LOCAL session_replication_role=replica;
INSERT INTO auth.users(id,email) SELECT md5(i::text)::uuid,i||'@local.test' FROM generate_series(1,3)i;
INSERT INTO public.profiles(id,email,name,role,enabled)
SELECT md5(i::text)::uuid,i||'@local.test','Test',r,true
FROM unnest(ARRAY['COACH','CLUB','PARENT']) WITH ORDINALITY t(r,i);
SET LOCAL session_replication_role=origin;
INSERT INTO auth.oauth_consents
SELECT md5(i::text||j::text)::uuid,md5(i::text)::uuid,md5(j::text)::uuid,
       now()-j*interval '1 day',NULL::timestamptz
FROM generate_series(1,3)i CROSS JOIN generate_series(10,11)j;
SELECT private.notify_account(id,role,'enrollment','test') FROM public.profiles;

SET LOCAL ROLE authenticated;
DO $$
DECLARE
  c uuid := md5('10')::uuid;
  t timestamptz := now()-interval '10 days';
  r text;
BEGIN
  ASSERT NOT has_table_privilege('authenticated','private.mcp_inbox_grants','select');
  ASSERT NOT has_function_privilege('anon','public.set_mcp_inbox_access(uuid,timestamptz,boolean)','execute');
  FOR i IN 1..2 LOOP
    r := CASE i WHEN 1 THEN 'COACH' ELSE 'CLUB' END;
    PERFORM set_config('request.jwt.claim.sub',md5(i::text),true);
    PERFORM set_config('request.jwt.claims','{}',true);
    ASSERT public.notification_unread_count()=1;
    ASSERT NOT public.mcp_inbox_access(c,t);
    BEGIN
      PERFORM public.set_mcp_inbox_access(c,t-interval '1 second',true);
      RAISE EXCEPTION 'accepted stale grant';
    EXCEPTION WHEN insufficient_privilege THEN NULL; END;
    PERFORM set_config('request.jwt.claims',jsonb_build_object('client_id',c)::text,true);
    ASSERT NOT public.mcp_inbox_authorized(r);
    BEGIN
      PERFORM public.set_mcp_inbox_access(c,t,true);
      RAISE EXCEPTION 'assistant authorized itself';
    EXCEPTION WHEN insufficient_privilege THEN NULL; END;
    BEGIN
      PERFORM public.list_notifications();
      RAISE EXCEPTION 'read without consent';
    EXCEPTION WHEN insufficient_privilege THEN NULL; END;
    BEGIN
      PERFORM public.notification_unread_count();
      RAISE EXCEPTION 'count without consent';
    EXCEPTION WHEN insufficient_privilege THEN NULL; END;
    BEGIN
      PERFORM public.mark_notifications_read(NULL,true);
      RAISE EXCEPTION 'write without consent';
    EXCEPTION WHEN insufficient_privilege THEN NULL; END;
    PERFORM set_config('request.jwt.claims','{}',true);
    ASSERT public.set_mcp_inbox_access(c,t,true);
    ASSERT public.mcp_inbox_access(c,t);
    PERFORM set_config('request.jwt.claims',jsonb_build_object('client_id',md5('11')::uuid)::text,true);
    ASSERT NOT public.mcp_inbox_authorized(r);
    PERFORM set_config('request.jwt.claims',jsonb_build_object('client_id',c)::text,true);
    ASSERT public.mcp_inbox_authorized(r);
    ASSERT NOT public.mcp_inbox_authorized(CASE i WHEN 1 THEN 'CLUB' ELSE 'COACH' END);
    ASSERT public.notification_unread_count()=1;
    ASSERT (SELECT count(*) FROM public.list_notifications())=1;
    PERFORM public.mark_notifications_read(NULL,true);
    ASSERT public.notification_unread_count()=0;
    PERFORM set_config('request.jwt.claims','{}',true);
    ASSERT NOT public.set_mcp_inbox_access(c,t,false);
    ASSERT NOT public.mcp_inbox_access(c,t);
    ASSERT public.set_mcp_inbox_access(c,t,true);
  END LOOP;
  PERFORM set_config('request.jwt.claim.sub',md5('3'),true);
  BEGIN
    PERFORM public.set_mcp_inbox_access(c,t,true);
    RAISE EXCEPTION 'parent opted in';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $$;
RESET ROLE;
UPDATE auth.oauth_consents SET revoked_at=now() WHERE user_id=md5('1')::uuid;
SELECT private.apply_history_objection(md5('2')::uuid);
DO $$ BEGIN
  PERFORM set_config('request.jwt.claims',jsonb_build_object('client_id',md5('10')::uuid)::text,true);
  PERFORM set_config('request.jwt.claim.sub',md5('1'),true);
  ASSERT NOT public.mcp_inbox_authorized('COACH');
  UPDATE auth.oauth_consents SET revoked_at=NULL,granted_at=now() WHERE user_id=auth.uid();
  ASSERT NOT public.mcp_inbox_authorized('COACH');
  PERFORM set_config('request.jwt.claim.sub',md5('2'),true);
  ASSERT NOT public.mcp_inbox_authorized('CLUB');
  PERFORM set_config('request.jwt.claims','{}',true);
  BEGIN
    PERFORM public.set_mcp_inbox_access(md5('10')::uuid,now()-interval '10 days',true);
    RAISE EXCEPTION 'approved despite objection';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  UPDATE public.profiles SET enabled=false WHERE id=md5('1')::uuid;
  ASSERT NOT EXISTS(SELECT FROM private.mcp_inbox_grants);
END $$;
ROLLBACK;

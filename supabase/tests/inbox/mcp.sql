-- Same authenticated RPCs used by MCP. No network or delivery workers.
BEGIN;
SET session_replication_role=replica;
INSERT INTO auth.users(id,email) SELECT md5(i::text)::uuid,i||'@local.test' FROM generate_series(1,2)i;
INSERT INTO public.profiles(id,email,name,role,enabled)
SELECT md5(i::text)::uuid,i||'@local.test','Test',r,true
FROM unnest(ARRAY['COACH','CLUB']) WITH ORDINALITY t(r,i);
SET session_replication_role=origin;
SELECT private.notify_account(id,role,'announcement','new') FROM public.profiles;
UPDATE private.notification_inbox SET id=recipient;
-- Simulate stale entries from a different role and expired entries.
SET LOCAL session_replication_role=replica;
INSERT INTO private.notification_inbox(recipient,audience,kind,event_key,created_at)
SELECT id,CASE role WHEN 'CLUB' THEN 'COACH' ELSE 'CLUB' END,'announcement','wrong',now()
FROM public.profiles
UNION ALL SELECT id,role,'announcement','expired',now()-interval '31 days' FROM public.profiles;
SET LOCAL session_replication_role=origin;
SET LOCAL ROLE authenticated;
DO $$
BEGIN
 FOR i IN 1..2 LOOP
   PERFORM set_config('request.jwt.claim.sub',md5(i::text),true);
   ASSERT public.notification_unread_count()=1;
   ASSERT (SELECT id FROM public.list_notifications())=md5(i::text)::uuid;
   PERFORM public.mark_notifications_read(md5((3-i)::text)::uuid,false);
   ASSERT public.notification_unread_count()=1;
 END LOOP;
 PERFORM public.mark_notifications_read(NULL,true);
 ASSERT public.notification_unread_count()=0;
 PERFORM set_config('request.jwt.claim.sub',md5('1'),true);
 ASSERT public.notification_unread_count()=1;
 ASSERT NOT has_function_privilege('anon','public.notification_unread_count()','EXECUTE');
 ASSERT NOT has_function_privilege('anon','public.mark_notifications_read(uuid,boolean)','EXECUTE');
END $$;
RESET ROLE;
DO $$ BEGIN
 ASSERT NOT EXISTS(SELECT FROM private.notification_inbox WHERE event_key<>'new' AND read_at IS NOT NULL);
END $$;
SELECT private.apply_history_objection(md5('1')::uuid);
SELECT private.notify_account(md5('1')::uuid,'COACH','announcement','after');
SET LOCAL ROLE authenticated;
DO $$ BEGIN
 PERFORM set_config('request.jwt.claim.sub',md5('1'),true);
 ASSERT NOT EXISTS(SELECT FROM public.list_notifications());
 ASSERT public.notification_unread_count()=0;
 PERFORM public.mark_notifications_read(NULL,true);
 PERFORM set_config('request.jwt.claim.sub',md5('2'),true);
 ASSERT (SELECT count(*) FROM public.list_notifications())=1;
END $$;
ROLLBACK;

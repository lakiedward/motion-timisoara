BEGIN;
SET session_replication_role=replica;
INSERT INTO auth.users(id,email) SELECT md5(i::text)::uuid,i||'@local.test' FROM generate_series(1,5)i;
INSERT INTO public.profiles(id,email,name,role,enabled)
SELECT md5(i::text)::uuid,i||'@local.test','Test',r,true
FROM unnest(ARRAY['PARENT','COACH','CLUB','ADMIN','PARENT']) WITH ORDINALITY t(r,i);
SET session_replication_role=origin;
SELECT private.notify_account(id,role,'announcement','one') FROM public.profiles;
SELECT private.notify_account(id,role,'announcement','one') FROM public.profiles;
SELECT private.notify_account(id,role,'attendance','two') FROM public.profiles;
UPDATE private.notification_inbox SET id=recipient WHERE kind='announcement';
SET LOCAL ROLE authenticated;
DO $$
BEGIN
 FOR i IN 1..5 LOOP
    PERFORM set_config('request.jwt.claim.sub',md5(i::text),true);
    ASSERT public.notification_unread_count()=2;
    ASSERT (SELECT count(*) FROM public.list_notifications())=2;
    ASSERT (SELECT count(*) FROM public.list_notifications(1,1))=1;
    ASSERT EXISTS(SELECT FROM public.list_notifications() WHERE id=md5(i::text)::uuid);
    PERFORM public.mark_notifications_read(md5((i%5+1)::text)::uuid);
    PERFORM public.mark_notifications_read(NULL);
    ASSERT public.notification_unread_count()=2;
    PERFORM public.mark_notifications_read(md5(i::text)::uuid);
    PERFORM public.mark_notifications_read(md5(i::text)::uuid);
    ASSERT public.notification_unread_count()=1;
    PERFORM public.mark_notifications_read(NULL,true);
    ASSERT public.notification_unread_count()=0;
 END LOOP;
 ASSERT NOT has_function_privilege('anon','public.list_notifications(int,int)','execute');
 ASSERT NOT has_function_privilege('authenticated','private.notify_account(uuid,text,text,text)','execute');
 ASSERT NOT has_table_privilege('authenticated','private.notification_inbox','SELECT');
END $$;
RESET ROLE;
UPDATE public.profiles SET enabled=false WHERE id=md5('5')::uuid;
SET LOCAL ROLE authenticated;
DO $$ BEGIN ASSERT NOT EXISTS(SELECT FROM public.list_notifications()); END $$;
RESET ROLE;
UPDATE public.profiles SET deleted_at=now() WHERE id=md5('5')::uuid;
DO $$ BEGIN ASSERT NOT EXISTS(SELECT FROM private.notification_inbox WHERE recipient=md5('5')::uuid); END $$;
ROLLBACK;

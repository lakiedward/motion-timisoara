BEGIN;
SET LOCAL session_replication_role=replica;
INSERT INTO auth.users(id,email) VALUES(md5('owner')::uuid,'owner@example.org');
INSERT INTO public.profiles(id,email,name,role,enabled)
VALUES(md5('owner')::uuid,'owner@example.org','Test','COACH',true);
INSERT INTO public.subscriptions(id,subscriber_type,coach_user_id,status)
VALUES(md5('legacy')::uuid,'COACH',md5('owner')::uuid,'canceled');
SET LOCAL session_replication_role=origin;
UPDATE public.subscriptions SET updated_at=now() WHERE id=md5('legacy')::uuid;
DO $$ BEGIN
 ASSERT (SELECT cancellation_recorded_at IS NULL FROM public.subscriptions WHERE id=md5('legacy')::uuid);
END $$;
UPDATE public.subscriptions SET status='active' WHERE id=md5('legacy')::uuid;
UPDATE public.subscriptions SET cancel_at_period_end=true WHERE id=md5('legacy')::uuid;
DO $$
DECLARE stamp timestamptz;
BEGIN
 SELECT cancellation_recorded_at INTO stamp FROM public.subscriptions WHERE id=md5('legacy')::uuid;
 ASSERT stamp IS NOT NULL;
 UPDATE public.subscriptions SET status='canceled',cancellation_recorded_at='2001-01-01' WHERE id=md5('legacy')::uuid;
 ASSERT (SELECT cancellation_recorded_at=stamp FROM public.subscriptions WHERE id=md5('legacy')::uuid);
 UPDATE public.subscriptions SET status='active',cancel_at_period_end=false WHERE id=md5('legacy')::uuid;
 ASSERT (SELECT cancellation_recorded_at IS NULL FROM public.subscriptions WHERE id=md5('legacy')::uuid);
END $$;
ROLLBACK;

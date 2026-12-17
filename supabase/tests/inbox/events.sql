BEGIN;
CREATE FUNCTION pg_temp.u(i int) RETURNS uuid LANGUAGE sql AS $$ SELECT md5(i::text)::uuid $$;
SET LOCAL session_replication_role=replica;
INSERT INTO auth.users(id,email) SELECT pg_temp.u(i),i||'@local.test' FROM generate_series(1,5)i;
INSERT INTO public.profiles(id,email,name,role,enabled)
SELECT md5(i::text)::uuid,i||'@local.test','Test',r,true
FROM unnest(ARRAY['PARENT','COACH','CLUB','ADMIN','PARENT']) WITH ORDINALITY t(r,i);
INSERT INTO public.children(id,parent_id,name,birth_date) VALUES(pg_temp.u(6),pg_temp.u(1),'Test','2018-01-01');
INSERT INTO public.coach_profiles(id,user_id) VALUES(pg_temp.u(7),pg_temp.u(2));
INSERT INTO public.courses(id,name,sport_id,location_id,coach_id,club_id) VALUES(pg_temp.u(8),'Test',pg_temp.u(9),pg_temp.u(10),pg_temp.u(2),pg_temp.u(11));
SET LOCAL session_replication_role=origin;
INSERT INTO public.clubs(id,name,owner_user_id) VALUES(pg_temp.u(11),'Test',pg_temp.u(3));
SET LOCAL session_replication_role=replica;
UPDATE public.clubs SET approved_at=now() WHERE id=pg_temp.u(11);
SET LOCAL session_replication_role=origin;
INSERT INTO public.club_coaches(club_id,coach_profile_id) VALUES(pg_temp.u(11),pg_temp.u(7));
INSERT INTO public.enrollments(id,kind,entity_id,child_id,status,remaining_sessions,purchased_sessions)
VALUES(pg_temp.u(12),'COURSE',pg_temp.u(8),pg_temp.u(6),'ACTIVE',3,3);
UPDATE public.enrollments SET remaining_sessions=2 WHERE id=pg_temp.u(12);
INSERT INTO public.course_occurrences(course_id,starts_at,ends_at)
SELECT pg_temp.u(8),now()+i*interval '1 day',now()+i*interval '1 day'+interval '1 hour' FROM generate_series(1,2)i;
-- Simulate the distinct event key from the first request before the delete.
UPDATE private.notification_inbox SET event_key=pg_temp.u(8)::text||':previous' WHERE kind='schedule';
DELETE FROM public.course_occurrences WHERE course_id=pg_temp.u(8);
INSERT INTO public.payments(enrollment_id,method,status,amount)
VALUES(pg_temp.u(12),'CASH','SUCCEEDED',0);
DO $$ BEGIN ASSERT NOT EXISTS(SELECT FROM private.notification_inbox WHERE kind='payment'); END $$;
INSERT INTO public.payments(id,enrollment_id,method,status,amount)
VALUES(pg_temp.u(13),pg_temp.u(12),'CASH','SUCCEEDED',1000);
UPDATE public.payments SET status='PARTIAL',amount_refunded=300 WHERE id=pg_temp.u(13);
UPDATE public.payments SET status='SUCCEEDED',amount_refunded=0 WHERE id=pg_temp.u(13);
INSERT INTO public.feedback_rounds(id,offer_kind,course_id,parent_id,round_number,opens_at,closes_at)
VALUES(pg_temp.u(14),'COURSE',pg_temp.u(8),pg_temp.u(1),1,now(),now()+interval '1 day');
INSERT INTO public.feedback_answers(round_id,parent_id,score) VALUES(pg_temp.u(14),pg_temp.u(1),2);
INSERT INTO public.course_announcements(course_id,author_user_id,content) VALUES(pg_temp.u(8),pg_temp.u(2),'Test');
UPDATE private.push_events SET not_before=now() WHERE source_type='course_announcement';
SELECT private.import_notifications();
SELECT private.import_notifications();
-- A read notification must not swallow a later edit, even in the same minute.
SELECT set_config('request.jwt.claim.sub',pg_temp.u(1)::text,true);
DO $$
BEGIN
 ASSERT (SELECT count(*) FROM private.notification_inbox WHERE kind='schedule')=1;
 PERFORM public.mark_notifications_read((SELECT id FROM private.notification_inbox WHERE kind='schedule'));
 ASSERT NOT EXISTS (SELECT FROM public.list_notifications() WHERE kind='schedule' AND read_at IS NULL);
END $$;
INSERT INTO public.course_occurrences(course_id,starts_at,ends_at)
VALUES(pg_temp.u(8),now()+interval '7 days',now()+interval '7 days 1 hour');
DO $$
BEGIN
 ASSERT (SELECT count(*) FROM public.list_notifications() WHERE kind='schedule' AND read_at IS NULL)=1;
END $$;
UPDATE public.enrollments SET status='CANCELLED' WHERE id=pg_temp.u(12);
DO $$
BEGIN
 ASSERT NOT EXISTS(SELECT FROM private.notification_inbox WHERE recipient=pg_temp.u(5));
 ASSERT (SELECT array_agg(kind ORDER BY kind) FROM private.notification_inbox WHERE recipient=pg_temp.u(1))
   = ARRAY['announcement','cancellation','enrollment','low_sessions','payment','refund','schedule','schedule'];
 ASSERT (SELECT array_agg(kind ORDER BY kind) FROM private.notification_inbox WHERE recipient=pg_temp.u(2))
   = ARRAY['enrollment','review','withdrawal'];
 ASSERT (SELECT array_agg(kind ORDER BY kind) FROM private.notification_inbox WHERE recipient=pg_temp.u(3))
   = ARRAY['coach_change','enrollment','withdrawal'];
 ASSERT (SELECT array_agg(kind) FROM private.notification_inbox WHERE recipient=pg_temp.u(4))
   = ARRAY['club_approval'];
END $$;
ROLLBACK;

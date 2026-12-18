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
-- Child enrolled only in course 8. Both other offers would qualify under the club rule.
SET LOCAL session_replication_role=replica;
INSERT INTO public.courses(id,name,sport_id,location_id,coach_id,club_id,active)
VALUES(pg_temp.u(20),'Other',pg_temp.u(9),pg_temp.u(10),pg_temp.u(2),pg_temp.u(11),true);
INSERT INTO public.camps(id,title,slug,period_start,period_end,club_id)
VALUES(pg_temp.u(21),'Other','other-camp',current_date,current_date+7,pg_temp.u(11));
INSERT INTO public.push_devices(id,user_id,session_id,installation_id,token,platform,consent_role,consent_version)
SELECT pg_temp.u(i),pg_temp.u(1),pg_temp.u(35),pg_temp.u(i+10),repeat(i::text,30),platform,
 CASE WHEN i=30 THEN 'PARENT' END,CASE WHEN i=30 THEN 'web-inbox-v1' END
FROM (VALUES(30,'web'),(31,'android')) d(i,platform);
SET LOCAL session_replication_role=origin;
INSERT INTO private.push_events(id,source_type,source_id,context,not_before)
SELECT pg_temp.u(i+200),CASE WHEN i=21 THEN 'camp' ELSE 'course' END,pg_temp.u(i),
 jsonb_build_object('clubId',pg_temp.u(11)),now()-interval '1 hour' FROM generate_series(20,71)i;
-- Neither free text nor offers may consume the 50-slot batch.
INSERT INTO public.course_announcements(course_id,author_user_id,content)
SELECT pg_temp.u(8),pg_temp.u(2),'Test '||i FROM generate_series(1,52)i;
UPDATE private.push_events SET not_before=now()-interval '30 minutes' WHERE source_type='course_announcement';
INSERT INTO public.feedback_rounds(id,offer_kind,course_id,parent_id,round_number,opens_at,closes_at)
VALUES(pg_temp.u(14),'COURSE',pg_temp.u(8),pg_temp.u(1),1,now(),now()+interval '1 day');
UPDATE private.push_events SET not_before=now() WHERE source_type='feedback_round';
SELECT private.import_notifications();
DO $$ BEGIN
 ASSERT (SELECT count(*) FROM private.push_events e WHERE source_type IN ('course','camp')
   AND private.push_message(e,pg_temp.u(1)) IS NOT NULL)=2;
 ASSERT NOT EXISTS(SELECT FROM private.notification_inbox WHERE kind IN ('course','camp'));
 ASSERT (SELECT count(*) FROM private.notification_inbox WHERE kind='feedback')=1;
END $$;
-- Simulate prior read/unread history and queued rows without activating push.
INSERT INTO private.notification_inbox(recipient,audience,kind,event_key,read_at)
SELECT pg_temp.u(1),'PARENT',source_type,id::text,CASE WHEN source_type='camp' THEN now() END
FROM private.push_events WHERE id IN (pg_temp.u(220),pg_temp.u(221));
INSERT INTO private.push_events(source_type,source_id,inbox_checked_at)
SELECT 'inbox',id,now() FROM private.notification_inbox WHERE kind IN ('course','camp','feedback');
INSERT INTO private.push_deliveries(event_id,user_id,binding_id)
SELECT id,pg_temp.u(1),pg_temp.u(CASE WHEN source_type='inbox' THEN 30 ELSE 31 END)
FROM private.push_events WHERE source_type='inbox' OR id=pg_temp.u(220);
DO $$ BEGIN ASSERT (SELECT count(*) FROM private.push_deliveries)=4; END $$;
\i /tmp/migrations/00198_service_history_only.sql
\i /tmp/migrations/00198_service_history_only.sql
INSERT INTO public.course_announcements(course_id,author_user_id,content) VALUES(pg_temp.u(8),pg_temp.u(2),'Later');
UPDATE private.push_events SET not_before=now(),inbox_checked_at=NULL WHERE source_type='course_announcement';
SELECT private.import_notifications();
SELECT private.import_notifications();
DO $$ BEGIN
 ASSERT NOT EXISTS(SELECT FROM private.notification_inbox WHERE kind IN ('course','camp'));
 ASSERT (SELECT count(*) FROM private.push_events WHERE source_type IN ('course','camp') AND inbox_checked_at IS NULL)=52;
 ASSERT (SELECT count(*) FROM private.push_events WHERE source_type='course_announcement' AND inbox_checked_at IS NULL)=53;
 ASSERT (SELECT count(*) FROM private.push_events WHERE source_type='inbox')=1;
 ASSERT (SELECT count(*) FROM private.notification_inbox WHERE kind='feedback')=1;
 ASSERT NOT EXISTS(SELECT FROM private.notification_inbox WHERE kind='announcement');
 ASSERT (SELECT count(*) FROM private.push_deliveries)=2;
 ASSERT EXISTS(SELECT FROM private.push_deliveries WHERE event_id=pg_temp.u(220) AND binding_id=pg_temp.u(31));
 ASSERT EXISTS(SELECT FROM private.push_deliveries d JOIN private.push_events e ON e.id=d.event_id
   JOIN private.notification_inbox n ON n.id=e.source_id WHERE n.kind='feedback' AND d.binding_id=pg_temp.u(30));
END $$;
ROLLBACK;

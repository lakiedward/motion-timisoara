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
SET LOCAL session_replication_role=replica;
INSERT INTO public.push_devices(id,user_id,session_id,installation_id,token,platform,consent_role,consent_version)
SELECT pg_temp.u(i),pg_temp.u(1),pg_temp.u(35),pg_temp.u(i+10),repeat(i::text,30),platform,
 CASE WHEN i=30 THEN 'PARENT' END,CASE WHEN i=30 THEN 'web-inbox-v1' END
FROM (VALUES(30,'web'),(31,'android')) d(i,platform);
SET LOCAL session_replication_role=origin;
INSERT INTO public.course_announcements(id,course_id,author_user_id,content)
VALUES(pg_temp.u(50),pg_temp.u(8),pg_temp.u(2),'Ora schimbata');
INSERT INTO public.club_announcements(id,club_id,author_user_id,title,content)
VALUES(pg_temp.u(51),pg_temp.u(11),pg_temp.u(3),'Test','Reducere 25%');
UPDATE private.push_events SET not_before=now() WHERE source_type IN ('course_announcement','club_announcement');
SELECT private.import_notifications();
DO $$ BEGIN
 ASSERT (SELECT count(*) FROM private.push_events e WHERE source_id IN (pg_temp.u(50),pg_temp.u(51))
   AND private.push_message(e,pg_temp.u(1))->>'kind'='announcement' AND inbox_checked_at IS NULL)=2;
 ASSERT NOT EXISTS(SELECT FROM private.notification_inbox WHERE kind='announcement');
END $$;
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub',pg_temp.u(1)::text,true);
DO $$ BEGIN
 ASSERT public.get_parent_announcement_feed()->'items' @> '[{"content":"Ora schimbata"},{"content":"Reducere 25%"}]'::jsonb;
END $$;
RESET ROLE;

-- Old read/unread and orphaned imports, queued and reserved web jobs, shared Android sources.
INSERT INTO private.notification_inbox(recipient,audience,kind,event_key,read_at)
SELECT pg_temp.u(1),'PARENT','announcement',id::text,CASE WHEN source_id=pg_temp.u(50) THEN now() END
FROM private.push_events WHERE source_id IN (pg_temp.u(50),pg_temp.u(51))
UNION ALL SELECT pg_temp.u(1),'PARENT','announcement',pg_temp.u(99)::text,NULL;
INSERT INTO private.push_events(source_type,source_id,inbox_checked_at)
SELECT 'inbox',id,now() FROM private.notification_inbox WHERE kind='announcement';
INSERT INTO private.push_deliveries(event_id,user_id,binding_id,state,lease_id)
SELECT e.id,pg_temp.u(1),d.id,CASE WHEN i THEN 'sending' ELSE 'pending' END,
 CASE WHEN i THEN gen_random_uuid() END
FROM private.push_events e CROSS JOIN public.push_devices d
CROSS JOIN LATERAL (SELECT e.source_type IN ('course_announcement','inbox') AS i) a
WHERE e.source_type IN ('course_announcement','club_announcement') OR (e.source_type='inbox' AND d.platform='web');
DO $$ BEGIN ASSERT (SELECT count(*) FROM private.push_deliveries)=7; END $$;
\i /tmp/migrations/00202_structured_history_only.sql
\i /tmp/migrations/00202_structured_history_only.sql
UPDATE public.course_announcements SET content='Reducere 25%' WHERE id=pg_temp.u(50);
UPDATE public.club_announcements SET content='Ora schimbata' WHERE id=pg_temp.u(51);
UPDATE private.push_events SET not_before=now() WHERE source_type IN ('course_announcement','club_announcement');
SELECT private.import_notifications();
SELECT private.import_notifications();
SET LOCAL ROLE authenticated;
DO $$ BEGIN
 ASSERT public.get_parent_announcement_feed()->'items' @> '[{"source":"coach","content":"Reducere 25%"},{"source":"club","content":"Ora schimbata"}]'::jsonb;
 PERFORM set_config('request.jwt.claim.sub',pg_temp.u(5)::text,true);
 ASSERT jsonb_array_length(public.get_parent_announcement_feed()->'items')=0;
END $$;
RESET ROLE;
DO $$ BEGIN
 ASSERT NOT EXISTS(SELECT FROM private.notification_inbox WHERE kind IN ('schedule','announcement'));
 ASSERT NOT EXISTS(SELECT FROM private.push_events WHERE source_type='inbox' OR inbox_checked_at IS NOT NULL);
 ASSERT (SELECT count(*) FROM private.push_deliveries)=2;
 ASSERT (SELECT count(*) FROM private.push_deliveries WHERE binding_id=pg_temp.u(31))=2;
END $$;
INSERT INTO public.course_occurrences(id,course_id,starts_at,ends_at)
VALUES(pg_temp.u(55),pg_temp.u(8),now()+interval '1 day',now()+interval '25 hours');
DELETE FROM private.notification_inbox WHERE kind='schedule';
UPDATE public.course_occurrences SET starts_at=starts_at+interval '1 hour',ends_at=ends_at+interval '1 hour'
WHERE id=pg_temp.u(55);
DO $$ BEGIN
 ASSERT (SELECT count(*) FROM private.notification_inbox WHERE kind='schedule')=1;
 ASSERT EXISTS(SELECT FROM private.notification_inbox WHERE kind='schedule' AND recipient=pg_temp.u(1)
   AND audience='PARENT' AND read_at IS NULL AND event_key LIKE pg_temp.u(8)::text||':%');
END $$;
ROLLBACK;

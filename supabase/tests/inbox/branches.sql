-- Synthetic accounts. Enable all triggers before exercising the event producers.
BEGIN;
CREATE FUNCTION pg_temp.u(i int) RETURNS uuid LANGUAGE sql AS $$ SELECT md5(i::text)::uuid $$;
SET LOCAL session_replication_role=replica;
INSERT INTO auth.users(id,email) SELECT pg_temp.u(i),i||'@local.test' FROM generate_series(1,5)i;
INSERT INTO public.profiles(id,email,name,role,enabled)
SELECT md5(i::text)::uuid,i||'@local.test','Test',r,true
FROM unnest(ARRAY['PARENT','COACH','CLUB','ADMIN','PARENT']) WITH ORDINALITY t(r,i);
INSERT INTO public.children(id,parent_id,name,birth_date) VALUES(pg_temp.u(6),pg_temp.u(1),'Test','2018-01-01');
INSERT INTO public.coach_profiles(id,user_id) VALUES(pg_temp.u(7),pg_temp.u(2));
INSERT INTO public.clubs(id,name,owner_user_id,approved_at) VALUES(pg_temp.u(11),'Test',pg_temp.u(3),now());
INSERT INTO public.club_coaches(club_id,coach_profile_id,is_head) VALUES(pg_temp.u(11),pg_temp.u(7),false);
INSERT INTO public.sports(id,code,name) VALUES(pg_temp.u(9),'FIXTURE','Test');
INSERT INTO public.locations(id,name,type) VALUES(pg_temp.u(10),'Test','POOL');
INSERT INTO public.courses(id,name,sport_id,location_id,coach_id,club_id) VALUES(pg_temp.u(8),'Test',pg_temp.u(9),pg_temp.u(10),pg_temp.u(2),pg_temp.u(11));
INSERT INTO public.activities(id,name,sport_id,location_id,coach_id,club_id,activity_date,start_time,end_time)
VALUES(pg_temp.u(20),'A',pg_temp.u(9),pg_temp.u(10),pg_temp.u(2),pg_temp.u(11),current_date+3,'10:00','11:00');
INSERT INTO public.camps(id,title,slug,period_start,period_end,club_id)
VALUES(pg_temp.u(21),'C','camp-test',current_date+5,current_date+7,pg_temp.u(11));
INSERT INTO public.camp_coaches(camp_id,coach_profile_id,status) VALUES(pg_temp.u(21),pg_temp.u(7),'accepted');
SET LOCAL session_replication_role=origin;
CREATE FUNCTION pg_temp.event(i int) RETURNS text LANGUAGE sql AS $$
 SELECT pg_temp.u(i)::text||':'||txid_current()::text
$$;
CREATE TEMP TABLE expected(account int,kind text,event_key text NOT NULL);
-- Compare the complete multiset, including unexpected recipients and duplicates.
-- Only the random schedule batch UUID varies. Its prefix must identify the offer.
CREATE FUNCTION pg_temp.check_inbox() RETURNS void LANGUAGE plpgsql AS $$
BEGIN
 ASSERT NOT EXISTS (
   WITH actual AS (
     SELECT recipient,audience,kind,
       CASE WHEN kind='schedule' AND event_key ~ '^[0-9a-f-]{36}:[0-9a-f-]{36}$'
         THEN split_part(event_key,':',1) ELSE event_key END
     FROM private.notification_inbox
   ), wanted AS (
     SELECT pg_temp.u(account), (ARRAY['PARENT','COACH','CLUB','ADMIN'])[account],kind,event_key
     FROM expected
   )
   (TABLE actual EXCEPT ALL TABLE wanted) UNION ALL (TABLE wanted EXCEPT ALL TABLE actual)
 ), 'unexpected or missing inbox event';
END $$;
-- Seed the future session before enrollment so only the later time change can notify.
INSERT INTO public.course_occurrences(id,course_id,starts_at,ends_at)
VALUES(pg_temp.u(55),pg_temp.u(8),now()+interval '1 day',now()+interval '25 hours');
INSERT INTO public.enrollments(id,kind,entity_id,child_id,status,remaining_sessions,purchased_sessions)
VALUES(pg_temp.u(12),'COURSE',pg_temp.u(8),pg_temp.u(6),'ACTIVE',0,3),
(pg_temp.u(22),'ACTIVITY',pg_temp.u(20),pg_temp.u(6),'ACTIVE',0,0),
(pg_temp.u(23),'CAMP',pg_temp.u(21),pg_temp.u(6),'ACTIVE',0,0);
INSERT INTO expected SELECT account,'enrollment',pg_temp.event(enrollment)
FROM generate_series(1,3) account CROSS JOIN unnest(ARRAY[12,22,23]) enrollment;
SELECT pg_temp.check_inbox();
UPDATE public.activities SET start_time=start_time;
UPDATE public.camps SET period_end=period_end;
INSERT INTO public.course_occurrences(course_id,starts_at,ends_at)
VALUES(pg_temp.u(8),now()-interval '2 days',now()-interval '1 day');
SELECT pg_temp.check_inbox();
UPDATE public.activities SET start_time='10:15';
UPDATE public.camps SET period_end=period_end+1;
INSERT INTO expected VALUES (1,'schedule',pg_temp.u(20)::text),(1,'schedule',pg_temp.u(21)::text);
SELECT pg_temp.check_inbox();
INSERT INTO public.payments(id,enrollment_id,method,status,amount)
VALUES(pg_temp.u(30),pg_temp.u(12),'CASH','PENDING',1000);
UPDATE public.payments SET status='FAILED';
SELECT pg_temp.check_inbox();
UPDATE public.payments SET status='SUCCEEDED';
UPDATE public.payments SET status='REFUNDED',amount_refunded=1000;
INSERT INTO expected VALUES (1,'payment',pg_temp.event(30)),(1,'refund',pg_temp.event(30));
SELECT pg_temp.check_inbox();
INSERT INTO public.enrollment_monthly_packages(enrollment_id,payment_id,sessions,valid_from,valid_until)
SELECT pg_temp.u(12),pg_temp.u(30),3,d,d+interval '1 month - 1 day'
FROM (SELECT date_trunc('month',public.bucharest_date(now()))::date d) t;
UPDATE public.enrollment_monthly_packages SET sessions_used=1;
INSERT INTO expected VALUES (1,'low_sessions',pg_temp.event(12));
SELECT pg_temp.check_inbox();
DELETE FROM private.notification_inbox WHERE kind='low_sessions';
UPDATE public.enrollment_monthly_packages SET sessions_used=2;
UPDATE public.enrollment_monthly_packages SET sessions_used=0;
DELETE FROM expected WHERE kind='low_sessions';
SELECT pg_temp.check_inbox();
INSERT INTO public.competitions(id,title,slug,description,coach_id,start_at,end_at,registration_deadline_at,location_text)
VALUES(pg_temp.u(40),'Test','test','Test',pg_temp.u(2),now()+interval '20 days',now()+interval '21 days',now()+interval '10 days','Test');
INSERT INTO public.enrollments(id,kind,entity_id,adult_profile_id,status)
VALUES(pg_temp.u(41),'COMPETITION',pg_temp.u(40),pg_temp.u(1),'ACTIVE');
INSERT INTO expected VALUES (1,'enrollment',pg_temp.event(41)),(2,'enrollment',pg_temp.event(41));
SELECT pg_temp.check_inbox();
UPDATE public.enrollments SET status='CANCELLED' WHERE id=pg_temp.u(41);
INSERT INTO expected VALUES (1,'cancellation',pg_temp.event(41)),(2,'withdrawal',pg_temp.event(41));
SELECT pg_temp.check_inbox();
INSERT INTO public.club_announcements(id,club_id,author_user_id,title,content)
VALUES(pg_temp.u(51),pg_temp.u(11),pg_temp.u(3),'Test','Reducere 25%');
INSERT INTO public.course_announcements(id,course_id,author_user_id,content)
VALUES(pg_temp.u(54),pg_temp.u(8),pg_temp.u(2),'Ora schimbata');
INSERT INTO public.attendance(id,occurrence_id,child_id,status)
SELECT pg_temp.u(52),id,pg_temp.u(6),'PRESENT' FROM public.course_occurrences WHERE course_id=pg_temp.u(8) AND ends_at<now();
INSERT INTO public.feedback_rounds(id,offer_kind,camp_id,parent_id,round_number,opens_at,closes_at)
VALUES(pg_temp.u(50),'CAMP',pg_temp.u(21),pg_temp.u(1),1,now(),now()+interval '2 days');
UPDATE private.push_events SET not_before=now() WHERE source_type IN ('course_announcement','club_announcement','feedback_round','attendance');
INSERT INTO expected
SELECT 1,k,(SELECT id::text FROM private.push_events WHERE source_type=t AND source_id=pg_temp.u(i))
FROM (VALUES ('attendance','attendance',52),('feedback','feedback_round',50)) v(k,t,i);
SELECT private.import_notifications();
SELECT pg_temp.check_inbox();
SELECT private.import_notifications();
SELECT pg_temp.check_inbox();
DO $$ BEGIN
 ASSERT NOT EXISTS (SELECT FROM private.notification_inbox WHERE kind='announcement');
END $$;
UPDATE public.course_occurrences SET starts_at=starts_at+interval '1 hour',ends_at=ends_at+interval '1 hour'
WHERE id=pg_temp.u(55);
INSERT INTO expected VALUES (1,'schedule',pg_temp.u(8)::text);
SELECT pg_temp.check_inbox();
SELECT private.import_notifications();
SELECT pg_temp.check_inbox();
INSERT INTO public.feedback_answers(id,round_id,parent_id,score) VALUES(pg_temp.u(53),pg_temp.u(50),pg_temp.u(1),4);
INSERT INTO expected VALUES (2,'review',pg_temp.u(53)::text);
SELECT pg_temp.check_inbox();
UPDATE public.club_coaches SET is_head=false;
SELECT pg_temp.check_inbox();
UPDATE public.club_coaches SET is_head=true;
INSERT INTO expected VALUES (3,'coach_change',pg_temp.u(11)::text||':'||pg_temp.event(7));
SELECT pg_temp.check_inbox();
DELETE FROM private.notification_inbox WHERE kind='coach_change';
DELETE FROM public.club_coaches;
SELECT pg_temp.check_inbox();
UPDATE public.clubs SET approved_at=NULL;
INSERT INTO expected VALUES (4,'club_approval',pg_temp.event(11));
SELECT pg_temp.check_inbox();
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub',pg_temp.u(1)::text,true);
DO $$ BEGIN
 ASSERT public.get_parent_announcement_feed()->'items' @>
   '[{"source":"coach","content":"Ora schimbata"},{"source":"club","content":"Reducere 25%"}]'::jsonb;
END $$;
RESET ROLE;
ROLLBACK;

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
CREATE FUNCTION pg_temp.total(i int,k text) RETURNS int LANGUAGE sql AS $$
 SELECT count(*)::int FROM private.notification_inbox WHERE recipient=pg_temp.u(i) AND kind=k
$$;
INSERT INTO public.enrollments(id,kind,entity_id,child_id,status,remaining_sessions,purchased_sessions)
VALUES(pg_temp.u(12),'COURSE',pg_temp.u(8),pg_temp.u(6),'ACTIVE',0,3),
(pg_temp.u(22),'ACTIVITY',pg_temp.u(20),pg_temp.u(6),'ACTIVE',0,0),
(pg_temp.u(23),'CAMP',pg_temp.u(21),pg_temp.u(6),'ACTIVE',0,0);
DO $$ BEGIN
 FOR i IN 1..3 LOOP ASSERT pg_temp.total(i,'enrollment')=3; END LOOP;
END $$;
UPDATE public.activities SET start_time=start_time;
UPDATE public.camps SET period_end=period_end;
INSERT INTO public.course_occurrences(course_id,starts_at,ends_at)
VALUES(pg_temp.u(8),now()-interval '2 days',now()-interval '1 day');
DO $$ BEGIN ASSERT pg_temp.total(1,'schedule')=0; END $$;
UPDATE public.activities SET start_time='10:15';
UPDATE public.camps SET period_end=period_end+1;
DO $$ BEGIN ASSERT pg_temp.total(1,'schedule')=2; END $$;
INSERT INTO public.payments(id,enrollment_id,method,status,amount)
VALUES(pg_temp.u(30),pg_temp.u(12),'CASH','PENDING',1000);
UPDATE public.payments SET status='FAILED';
DO $$ BEGIN ASSERT pg_temp.total(1,'payment')=0; END $$;
UPDATE public.payments SET status='SUCCEEDED';
UPDATE public.payments SET status='REFUNDED',amount_refunded=1000;
DO $$ BEGIN ASSERT pg_temp.total(1,'payment')=1 AND pg_temp.total(1,'refund')=1; END $$;
INSERT INTO public.enrollment_monthly_packages(enrollment_id,payment_id,sessions,valid_from,valid_until)
SELECT pg_temp.u(12),pg_temp.u(30),3,d,d+interval '1 month - 1 day'
FROM (SELECT date_trunc('month',public.bucharest_date(now()))::date d) t;
UPDATE public.enrollment_monthly_packages SET sessions_used=1;
DO $$ BEGIN ASSERT pg_temp.total(1,'low_sessions')=1; END $$;
DELETE FROM private.notification_inbox WHERE kind='low_sessions';
UPDATE public.enrollment_monthly_packages SET sessions_used=2;
UPDATE public.enrollment_monthly_packages SET sessions_used=0;
DO $$ BEGIN ASSERT pg_temp.total(1,'low_sessions')=0; END $$;
INSERT INTO public.competitions(id,title,slug,description,coach_id,start_at,end_at,registration_deadline_at,location_text)
VALUES(pg_temp.u(40),'Test','test','Test',pg_temp.u(2),now()+interval '20 days',now()+interval '21 days',now()+interval '10 days','Test');
INSERT INTO public.enrollments(id,kind,entity_id,adult_profile_id,status)
VALUES(pg_temp.u(41),'COMPETITION',pg_temp.u(40),pg_temp.u(1),'ACTIVE');
UPDATE public.enrollments SET status='CANCELLED' WHERE id=pg_temp.u(41);
DO $$ BEGIN
 ASSERT pg_temp.total(1,'cancellation')=1 AND pg_temp.total(2,'withdrawal')=1;
 ASSERT pg_temp.total(3,'withdrawal')=0;
END $$;
INSERT INTO public.club_announcements(club_id,author_user_id,title,content)
VALUES(pg_temp.u(11),pg_temp.u(3),'Test','Test');
INSERT INTO public.attendance(occurrence_id,child_id,status)
SELECT id,pg_temp.u(6),'PRESENT' FROM public.course_occurrences WHERE course_id=pg_temp.u(8);
INSERT INTO public.feedback_rounds(id,offer_kind,camp_id,parent_id,round_number,opens_at,closes_at)
VALUES(pg_temp.u(50),'CAMP',pg_temp.u(21),pg_temp.u(1),1,now(),now()+interval '2 days');
UPDATE private.push_events SET not_before=now() WHERE source_type IN ('club_announcement','feedback_round','attendance');
SELECT private.import_notifications();
SELECT private.import_notifications();
INSERT INTO public.feedback_answers(round_id,parent_id,score) VALUES(pg_temp.u(50),pg_temp.u(1),4);
DO $$ BEGIN
 ASSERT pg_temp.total(1,'announcement')=1, 'club announcement';
 ASSERT pg_temp.total(1,'attendance')=1, 'attendance';
 ASSERT pg_temp.total(1,'feedback')=1, 'feedback';
 ASSERT pg_temp.total(2,'review')=1, 'camp coach';
END $$;
UPDATE public.club_coaches SET is_head=false;
DO $$ BEGIN ASSERT pg_temp.total(3,'coach_change')=0; END $$;
UPDATE public.club_coaches SET is_head=true;
DO $$ BEGIN ASSERT pg_temp.total(3,'coach_change')=1; END $$;
DELETE FROM private.notification_inbox WHERE kind='coach_change';
DELETE FROM public.club_coaches;
DO $$ BEGIN ASSERT pg_temp.total(3,'coach_change')=1; END $$;
UPDATE public.clubs SET approved_at=NULL;
DO $$ BEGIN
 ASSERT pg_temp.total(4,'club_approval')=1;
 ASSERT NOT EXISTS(SELECT FROM private.notification_inbox WHERE recipient=pg_temp.u(5));
END $$;
ROLLBACK;

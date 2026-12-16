\set ON_ERROR_STOP on
\set QUIET on
\o /dev/null
SET client_min_messages = warning;
RESET ROLE;
SELECT set_config('request.jwt.claim.sub', '', false), set_config('request.jwt.claims', '', false);

-- Organizer summary and "new answers" (00181). Runs after contract.sql and reuses its helpers and accounts:
-- 2 COACH owner of club B, 3 COACH of course 2101, 10 COACH accepted on camp 7101, 6 unrelated COACH, 5 ADMIN,
-- 4 and 12 parents. Offers 7101 and 2101 are new here, so the state left by contract.sql does not matter.
SET session_replication_role = replica;
INSERT INTO public.camps (id, title, slug, period_start, period_end, club_id, coach_id) VALUES
    (public.test_uuid(7101), 'Tabara organizator', 'tabara-org', public.test_today() - 9, public.test_today() - 3, public.test_uuid(1002), NULL);
INSERT INTO public.camp_coaches (camp_id, coach_profile_id, status) VALUES
    (public.test_uuid(7101), public.test_uuid(110), 'accepted');
INSERT INTO public.courses (id, name, sport_id, coach_id, location_id, club_id, active) VALUES
    (public.test_uuid(2101), 'Curs organizator', public.test_uuid(900), public.test_uuid(3), public.test_uuid(950), public.test_uuid(1002), true);
INSERT INTO public.feedback_rounds (id, offer_kind, camp_id, course_id, parent_id, round_number, opens_at, closes_at) VALUES
    (public.test_uuid(8101), 'CAMP', public.test_uuid(7101), NULL, public.test_uuid(4), 1, now() - INTERVAL '2 days', now() + INTERVAL '12 days'),
    (public.test_uuid(8102), 'CAMP', public.test_uuid(7101), NULL, public.test_uuid(12), 1, now() - INTERVAL '2 days', now() + INTERVAL '12 days'),
    (public.test_uuid(8103), 'COURSE', NULL, public.test_uuid(2101), public.test_uuid(4), 1, now() - INTERVAL '2 days', now() + INTERVAL '12 days');
INSERT INTO public.feedback_answers (id, round_id, parent_id, score, created_at) VALUES
    (public.test_uuid(8201), public.test_uuid(8101), public.test_uuid(4), 5, now() - INTERVAL '1 day'),
    (public.test_uuid(8202), public.test_uuid(8102), public.test_uuid(12), 2, now() - INTERVAL '2 hours'),
    (public.test_uuid(8203), public.test_uuid(8103), public.test_uuid(4), 4, now() - INTERVAL '3 hours');
SET session_replication_role = origin;

CREATE FUNCTION public.test_summary(p_offer INTEGER) RETURNS TEXT LANGUAGE sql STABLE AS $$
    SELECT s.offer_kind || '/' || s.offer_title || '/' || s.answer_count || '/' || coalesce(s.average_score::TEXT, '-') || '/' || s.new_count
      FROM public.my_offer_feedback_summary() s WHERE s.offer_id = public.test_uuid(p_offer)
$$;
GRANT EXECUTE ON FUNCTION public.test_summary(INTEGER) TO authenticated;

SELECT public.test_assert(
    (SELECT relrowsecurity FROM pg_class WHERE oid = 'private.feedback_offer_reads'::regclass)
    AND NOT has_table_privilege('authenticated', 'private.feedback_offer_reads', 'SELECT')
    AND NOT has_table_privilege('authenticated', 'private.feedback_offer_reads', 'INSERT')
    AND NOT has_function_privilege('anon', 'public.my_offer_feedback_summary()', 'EXECUTE')
    AND NOT has_function_privilege('anon', 'public.mark_offer_feedback_seen(text, uuid)', 'EXECUTE')
    AND has_function_privilege('authenticated', 'public.my_offer_feedback_summary()', 'EXECUTE')
    AND (SELECT bool_and(p.prosecdef AND p.proconfig = ARRAY['search_path=""']) FROM pg_proc p
          WHERE p.oid IN ('public.my_offer_feedback_summary()'::regprocedure, 'public.mark_offer_feedback_seen(text, uuid)'::regprocedure)),
    'organizer: the read table is closed to clients and the functions are SECURITY DEFINER with an empty search_path');

SET ROLE anon;
SELECT public.test_assert(public.test_try('SELECT * FROM public.my_offer_feedback_summary()') = '42501', 'organizer: anon cannot read the summary');
RESET ROLE;

SET ROLE authenticated;
SELECT public.test_act_as(2);
SELECT public.test_assert(public.test_summary(7101) = 'CAMP/Tabara organizator/2/3.50/2', 'organizer: the club owner sees the camp with its count, average and two new answers');
SELECT public.test_assert(public.test_summary(2101) = 'COURSE/Curs organizator/1/4.00/1', 'organizer: the club owner sees the course of his club');
SELECT public.test_assert(public.test_try(format('SELECT public.mark_offer_feedback_seen(%L, %L)', 'CAMP', public.test_uuid(7101))) = 'OK', 'organizer: the owner marks the camp as seen');
SELECT public.test_assert(public.test_summary(7101) = 'CAMP/Tabara organizator/2/3.50/0', 'organizer: opening the answers clears the new count');
SELECT public.test_assert(public.test_try(format('SELECT public.mark_offer_feedback_seen(%L, %L)', 'CAMP', public.test_uuid(7101))) = 'OK',
    'organizer: marking again is accepted');
SELECT public.test_assert((SELECT bool_and(NOT (x.new_count > 0 AND coalesce(x.seen_zero, false))) FROM (
        SELECT o.new_count, bool_or(o.new_count = 0) OVER (ORDER BY o.n ROWS BETWEEN UNBOUNDED PRECEDING AND 1 PRECEDING) AS seen_zero
          FROM (SELECT s.new_count, row_number() OVER () AS n FROM public.my_offer_feedback_summary() s) o) x)
    AND public.test_count('SELECT * FROM public.my_offer_feedback_summary() WHERE new_count = 0') >= 1
    AND public.test_count('SELECT * FROM public.my_offer_feedback_summary() WHERE new_count > 0') >= 1, 'organizer: offers with new answers come first');

SELECT public.test_act_as(10);
SELECT public.test_assert(public.test_summary(7101) = 'CAMP/Tabara organizator/2/3.50/2', 'organizer: the assigned camp coach keeps his own new count');
SELECT public.test_assert(public.test_summary(2101) IS NULL, 'organizer: the camp coach does not see a course he is not on');
SELECT public.test_act_as(3);
SELECT public.test_assert(public.test_summary(2101) = 'COURSE/Curs organizator/1/4.00/1' AND public.test_summary(7101) IS NULL,
    'organizer: the course coach sees his course only');
SELECT public.test_act_as(6);
SELECT public.test_assert(public.test_summary(7101) IS NULL AND public.test_summary(2101) IS NULL, 'organizer: an unrelated coach sees neither offer');
SELECT public.test_assert(public.test_hint(format('SELECT public.mark_offer_feedback_seen(%L, %L)', 'CAMP', public.test_uuid(7101))) = '42501/feedback_forbidden',
    'organizer: an unrelated coach cannot mark an offer as seen');
SELECT public.test_assert(public.test_hint(format('SELECT public.mark_offer_feedback_seen(%L, %L)', 'ACTIVITY', public.test_uuid(7101))) = '22023/invalid_request'
    AND public.test_hint('SELECT public.mark_offer_feedback_seen(''CAMP'', NULL)') = '22023/invalid_request', 'organizer: an invalid offer is refused');
SELECT public.test_act_as(5);
SELECT public.test_assert(public.test_summary(7101) IS NULL AND public.test_count('SELECT * FROM public.my_offer_feedback_summary()') = 0,
    'organizer: admin access alone lists no offers');
SELECT public.test_assert(public.test_try(format('SELECT public.mark_offer_feedback_seen(%L, %L)', 'COURSE', public.test_uuid(2101))) = 'OK',
    'organizer: admin can mark an offer as seen');
RESET ROLE;

SET session_replication_role = replica;
INSERT INTO public.feedback_rounds (id, offer_kind, course_id, parent_id, round_number, opens_at, closes_at)
    VALUES (public.test_uuid(8104), 'COURSE', public.test_uuid(2101), public.test_uuid(4), 2, now() - INTERVAL '1 hour', now() + INTERVAL '14 days');
INSERT INTO public.feedback_answers (id, round_id, parent_id, score, created_at)
    VALUES (public.test_uuid(8204), public.test_uuid(8104), public.test_uuid(4), 3, now() + INTERVAL '1 minute');
UPDATE public.feedback_answers SET hidden_at = now(), hidden_by = public.test_uuid(2) WHERE id = public.test_uuid(8202);
SET session_replication_role = origin;

SET ROLE authenticated;
SELECT public.test_act_as(3);
SELECT public.test_assert(public.test_try(format('SELECT public.mark_offer_feedback_seen(%L, %L)', 'COURSE', public.test_uuid(2101))) = 'OK', 'organizer: the course coach marks the course as seen');
SELECT public.test_assert(public.test_summary(2101) = 'COURSE/Curs organizator/2/3.50/1', 'organizer: an answer newer than the last visit counts as new');
SELECT public.test_act_as(2);
SELECT public.test_assert(public.test_summary(7101) = 'CAMP/Tabara organizator/1/5.00/0', 'organizer: a hidden answer leaves the count and the average');
SELECT public.test_act_as(10);
SELECT public.test_assert(public.test_summary(7101) = 'CAMP/Tabara organizator/1/5.00/1', 'organizer: a hidden answer is not new for the coach either');
RESET ROLE;
UPDATE public.feedback_answers SET hidden_at = now(), hidden_by = public.test_uuid(2) WHERE id = public.test_uuid(8201);
SET ROLE authenticated;
SELECT public.test_act_as(2);
SELECT public.test_assert(public.test_summary(7101) = 'CAMP/Tabara organizator/0/-/0', 'organizer: the owner still sees an offer whose answers are all hidden');
SELECT public.test_act_as(10);
SELECT public.test_assert(public.test_summary(7101) IS NULL, 'organizer: the coach does not see an offer whose answers are all hidden');
RESET ROLE;

UPDATE public.profiles SET enabled = false WHERE id = public.test_uuid(3);
SET ROLE authenticated;
SELECT public.test_act_as(3);
SELECT public.test_assert(public.test_hint('SELECT * FROM public.my_offer_feedback_summary()') = '42501/feedback_forbidden'
    AND public.test_hint(format('SELECT public.mark_offer_feedback_seen(%L, %L)', 'COURSE', public.test_uuid(2101))) = '42501/feedback_forbidden',
    'organizer: a disabled account gets neither function');
RESET ROLE;
UPDATE public.profiles SET enabled = true WHERE id = public.test_uuid(3);

SELECT public.test_assert((SELECT count(*) FROM private.feedback_offer_reads WHERE user_id = public.test_uuid(3)) = 1, 'organizer: one read row per account and offer');
SELECT public.test_assert((SELECT confdeltype = 'c' FROM pg_constraint WHERE conrelid = 'private.feedback_offer_reads'::regclass AND contype = 'f'
    AND confrelid = 'public.profiles'::regclass), 'organizer: deleting the account removes its read rows');

SELECT set_config('request.jwt.claim.sub', '', false), set_config('request.jwt.claims', '', false);
\o
SELECT count(*) AS passed_assertions FROM public.test_results;

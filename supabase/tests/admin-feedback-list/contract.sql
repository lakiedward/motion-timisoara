\set ON_ERROR_STOP on
\set QUIET on
\o /dev/null
SET client_min_messages = warning;

CREATE FUNCTION public.test_uuid(v INTEGER) RETURNS UUID LANGUAGE sql IMMUTABLE AS $$
    SELECT ('00000000-0000-0000-0000-' || lpad(v::TEXT, 12, '0'))::UUID
$$;
CREATE TABLE public.test_results (label TEXT PRIMARY KEY);
GRANT SELECT, INSERT ON public.test_results TO anon, authenticated, service_role;
CREATE FUNCTION public.test_assert(ok BOOLEAN, label TEXT) RETURNS VOID LANGUAGE plpgsql AS $$
BEGIN
    IF ok IS DISTINCT FROM true THEN RAISE EXCEPTION 'FAILED: %', label; END IF;
    INSERT INTO public.test_results VALUES (label);
END;
$$;
CREATE FUNCTION public.test_hint(p_sql TEXT) RETURNS TEXT LANGUAGE plpgsql AS $$
DECLARE v_hint TEXT;
BEGIN
    EXECUTE p_sql;
    RETURN 'OK';
EXCEPTION WHEN OTHERS THEN
    GET STACKED DIAGNOSTICS v_hint = PG_EXCEPTION_HINT;
    RETURN SQLSTATE || '/' || coalesce(nullif(v_hint, ''), '-');
END;
$$;
CREATE FUNCTION public.test_act_as(p_user INTEGER) RETURNS VOID LANGUAGE sql AS $$
    SELECT set_config('request.jwt.claim.sub', public.test_uuid(p_user)::TEXT, false),
        set_config('request.jwt.claims', jsonb_build_object('sub', public.test_uuid(p_user), 'role', 'authenticated')::TEXT, false);
$$;
CREATE FUNCTION public.test_ids(p_query TEXT DEFAULT NULL, p_kind TEXT DEFAULT NULL, p_hidden BOOLEAN DEFAULT false,
    p_max INTEGER DEFAULT NULL, p_before TIMESTAMPTZ DEFAULT NULL, p_before_id UUID DEFAULT NULL, p_limit INTEGER DEFAULT 25)
RETURNS TEXT LANGUAGE sql AS $$
    SELECT coalesce(string_agg(right(f.answer_id::TEXT, 4), ',' ORDER BY f.created_at DESC, f.answer_id DESC), '')
      FROM public.admin_feedback_answers(p_query, p_kind, p_hidden, p_max, p_before, p_before_id, p_limit) f
$$;
GRANT EXECUTE ON FUNCTION public.test_uuid(INTEGER), public.test_assert(BOOLEAN, TEXT), public.test_hint(TEXT),
    public.test_act_as(INTEGER), public.test_ids(TEXT, TEXT, BOOLEAN, INTEGER, TIMESTAMPTZ, UUID, INTEGER)
    TO anon, authenticated, service_role;

-- Fixtures ------------------------------------------------------------------------------------------
-- 1 CLUB owner of club A   2 ADMIN   3 PARENT Ioana Pop   4 PARENT Mihai Ionescu   5 COACH (independent course)
-- 6 disabled ADMIN
-- Answers (newest first): 8004 and 8003 share created_at (course, rounds 2 and 1, parent 3),
-- then 8002 (camp, parent 4, score 2, hidden by the admin), then 8001 (camp, parent 3, score 5).
SET session_replication_role = replica;
INSERT INTO auth.users (id, email)
    SELECT public.test_uuid(v), 'user-' || v || '@local.test' FROM generate_series(1, 6) v;
INSERT INTO public.profiles (id, email, name, role, enabled, deleted_at) VALUES
    (public.test_uuid(1), 'user-1@local.test', 'Club A', 'CLUB', true, NULL),
    (public.test_uuid(2), 'user-2@local.test', 'Admin Unu', 'ADMIN', true, NULL),
    (public.test_uuid(3), 'ioana@local.test', 'Ioana Pop', 'PARENT', true, NULL),
    (public.test_uuid(4), 'mihai.secret@local.test', 'Mihai Ionescu', 'PARENT', true, NULL),
    (public.test_uuid(5), 'user-5@local.test', 'Antrenor', 'COACH', true, NULL),
    (public.test_uuid(6), 'user-6@local.test', 'Admin Oprit', 'ADMIN', false, NULL);
INSERT INTO public.sports (id, code, name) VALUES (public.test_uuid(900), 'SWIM', 'Inot');
INSERT INTO public.locations (id, name, type) VALUES (public.test_uuid(950), 'Bazin', 'POOL');
INSERT INTO public.clubs (id, owner_user_id, name, approved_at) VALUES
    (public.test_uuid(1001), public.test_uuid(1), 'Club Delfinii', now());
INSERT INTO public.camps (id, title, slug, period_start, period_end, club_id, coach_id) VALUES
    (public.test_uuid(7001), 'Tabara de vara', 'tabara-vara', current_date - 10, current_date - 5, public.test_uuid(1001), NULL);
INSERT INTO public.courses (id, name, sport_id, coach_id, location_id, club_id, active) VALUES
    (public.test_uuid(2001), 'Curs de inot', public.test_uuid(900), public.test_uuid(5), public.test_uuid(950), NULL, true);
INSERT INTO public.feedback_rounds (id, offer_kind, camp_id, course_id, parent_id, round_number, opens_at, closes_at) VALUES
    (public.test_uuid(6001), 'CAMP', public.test_uuid(7001), NULL, public.test_uuid(3), 1, now() - INTERVAL '4 days', now() + INTERVAL '10 days'),
    (public.test_uuid(6002), 'CAMP', public.test_uuid(7001), NULL, public.test_uuid(4), 1, now() - INTERVAL '4 days', now() + INTERVAL '10 days'),
    (public.test_uuid(6003), 'COURSE', NULL, public.test_uuid(2001), public.test_uuid(3), 1, now() - INTERVAL '100 days', now() - INTERVAL '86 days'),
    (public.test_uuid(6004), 'COURSE', NULL, public.test_uuid(2001), public.test_uuid(3), 2, now() - INTERVAL '4 days', now() + INTERVAL '10 days');
INSERT INTO public.feedback_answers (id, round_id, parent_id, score, liked_text, change_text, value_text, would_recommend, created_at, hidden_at, hidden_by) VALUES
    (public.test_uuid(8001), public.test_uuid(6001), public.test_uuid(3), 5, 'Totul', NULL, NULL, 'YES', now() - INTERVAL '3 days', NULL, NULL),
    (public.test_uuid(8002), public.test_uuid(6002), public.test_uuid(4), 2, NULL, 'Mancarea', NULL, 'NO', now() - INTERVAL '2 days', now(), public.test_uuid(2)),
    (public.test_uuid(8003), public.test_uuid(6003), public.test_uuid(3), 1, NULL, 'Orarul', 'Mai multe ture', NULL, date_trunc('second', now()) - INTERVAL '1 day', NULL, NULL),
    (public.test_uuid(8004), public.test_uuid(6004), public.test_uuid(3), 4, NULL, NULL, 'Concursuri', NULL, date_trunc('second', now()) - INTERVAL '1 day', NULL, NULL);
SET session_replication_role = origin;

SELECT public.test_assert(pg_get_function_result('public.admin_feedback_answers(text, text, boolean, integer, timestamptz, uuid, integer)'::REGPROCEDURE) NOT LIKE '%email%',
    'the result never carries an email');
SELECT public.test_assert(NOT has_function_privilege('anon', 'public.admin_feedback_answers(text, text, boolean, integer, timestamptz, uuid, integer)', 'EXECUTE'),
    'anon cannot execute');

SET ROLE authenticated;

SELECT public.test_act_as(2);
SELECT public.test_assert(public.test_ids() = '8004,8003,8002,8001', 'admin sees every answer, newest first, ties by id');
SELECT public.test_assert((SELECT offer_title = 'Tabara de vara' AND club_name = 'Club Delfinii' AND club_id = public.test_uuid(1001)
        AND parent_name = 'Mihai Ionescu' AND score = 2 AND change_text = 'Mancarea' AND would_recommend = 'NO'
        AND hidden_at IS NOT NULL AND hidden_by_name = 'Admin Unu' AND offer_kind = 'CAMP' AND offer_id = public.test_uuid(7001)
        AND round_id = public.test_uuid(6002) AND round_number = 1 AND parent_id = public.test_uuid(4)
    FROM public.admin_feedback_answers() WHERE answer_id = public.test_uuid(8002)), 'a camp answer carries offer, club, parent and who hid it');
SELECT public.test_assert((SELECT offer_title = 'Curs de inot' AND club_id IS NULL AND club_name IS NULL AND round_number = 2
        AND value_text = 'Concursuri' AND hidden_by_name IS NULL
    FROM public.admin_feedback_answers() WHERE answer_id = public.test_uuid(8004)), 'a course without a club has no club name');
SELECT public.test_assert(public.test_ids(p_kind => 'CAMP') = '8002,8001', 'filter by camp');
SELECT public.test_assert(public.test_ids(p_kind => 'COURSE') = '8004,8003', 'filter by course');
SELECT public.test_assert(public.test_ids(p_hidden => true) = '8002', 'hidden answers only');
SELECT public.test_assert(public.test_ids(p_hidden => NULL) = '8004,8003,8002,8001', 'a null hidden filter means all');
SELECT public.test_assert(public.test_ids(p_max => 2) = '8003,8002', 'low scores only');
SELECT public.test_assert(public.test_ids(p_query => '  DELFINII ') = '8002,8001', 'search by club name, trimmed and case-insensitive');
SELECT public.test_assert(public.test_ids(p_query => 'inot') = '8004,8003', 'search by offer title');
SELECT public.test_assert(public.test_ids(p_query => 'ioana pop') = '8004,8003,8001', 'search by parent name');
SELECT public.test_assert(public.test_ids(p_query => 'mihai.secret@') = '8002', 'search by parent email');
SELECT public.test_assert(public.test_ids(p_query => '%') = '', 'search treats % literally');
SELECT public.test_assert(public.test_ids(p_query => '   ') = '8004,8003,8002,8001', 'a blank search means all');
SELECT public.test_assert(public.test_ids(p_query => 'pop', p_kind => 'CAMP', p_max => 5) = '8001', 'filters combine');
SELECT public.test_assert(public.test_ids(p_limit => 1) = '8004', 'limit 1');
SELECT public.test_assert(public.test_ids(p_limit => 0) = '8004', 'limit is at least 1');
SELECT public.test_assert(public.test_ids(p_limit => 1000) = '8004,8003,8002,8001', 'limit is capped, all rows fit');
SELECT public.test_assert(public.test_ids(p_before => (SELECT created_at FROM public.feedback_answers WHERE id = public.test_uuid(8004)),
    p_before_id => public.test_uuid(8004), p_limit => 1) = '8003', 'the next page keeps the row with the same time');
SELECT public.test_assert(public.test_ids(p_before => (SELECT created_at FROM public.feedback_answers WHERE id = public.test_uuid(8003)),
    p_before_id => public.test_uuid(8003)) = '8002,8001', 'the page after the tie');
SELECT public.test_assert(public.test_ids(p_before => (SELECT created_at FROM public.feedback_answers WHERE id = public.test_uuid(8002))) = '8002,8001',
    'a cursor without id keeps rows of that time');
SELECT public.test_assert(public.test_hint($$SELECT public.admin_feedback_answers(p_offer_kind => 'EVENT')$$) = '22023/invalid_request', 'unknown offer kind is refused');

SELECT public.test_act_as(1);
SELECT public.test_assert(public.test_hint('SELECT public.admin_feedback_answers()') = '42501/feedback_forbidden', 'club owner is refused');
SELECT public.test_act_as(3);
SELECT public.test_assert(public.test_hint('SELECT public.admin_feedback_answers()') = '42501/feedback_forbidden', 'parent is refused');
SELECT public.test_act_as(5);
SELECT public.test_assert(public.test_hint('SELECT public.admin_feedback_answers()') = '42501/feedback_forbidden', 'coach is refused');
SELECT public.test_act_as(6);
SELECT public.test_assert(public.test_hint('SELECT public.admin_feedback_answers()') = '42501/feedback_forbidden', 'disabled admin is refused');
SELECT set_config('request.jwt.claim.sub', '', false), set_config('request.jwt.claims', '{}', false);
SELECT public.test_assert(public.test_hint('SELECT public.admin_feedback_answers()') = '42501/feedback_forbidden', 'no session is refused');

RESET ROLE;
SELECT public.test_assert(NOT EXISTS (SELECT 1 FROM public.audit_logs WHERE target_entity_type = 'feedback_answers'), 'reading writes nothing to the audit log');

\o
SELECT format('admin feedback list: %s checks passed', count(*)) FROM public.test_results;

\set ON_ERROR_STOP on
\set QUIET on
\o /dev/null
SET client_min_messages = warning;

CREATE FUNCTION public.test_uuid(v INTEGER) RETURNS UUID LANGUAGE sql IMMUTABLE AS $$
    SELECT ('00000000-0000-0000-0000-' || lpad(v::TEXT, 12, '0'))::UUID
$$;
CREATE FUNCTION public.test_assert(ok BOOLEAN, label TEXT) RETURNS VOID LANGUAGE plpgsql AS $$
BEGIN
    IF ok IS DISTINCT FROM true THEN RAISE EXCEPTION 'FAILED: %', label; END IF;
END;
$$;
CREATE FUNCTION public.test_mark(p_actor INTEGER, p_request INTEGER, p_child INTEGER, p_status TEXT, p_session INTEGER DEFAULT 301)
RETURNS JSONB LANGUAGE sql AS $$
    SELECT public.record_attendance_transaction(public.test_uuid(p_actor), jsonb_build_object(
        'requestId', public.test_uuid(p_request), 'occurrenceId', public.test_uuid(p_session),
        'childId', public.test_uuid(p_child), 'status', p_status))
$$;
CREATE FUNCTION public.test_bulk(p_actor INTEGER, p_request INTEGER, p_child INTEGER) RETURNS JSONB LANGUAGE sql AS $$
    SELECT public.record_attendance_transaction(public.test_uuid(p_actor), jsonb_build_object(
        'requestId', public.test_uuid(p_request), 'occurrenceId', public.test_uuid(301),
        'childIds', jsonb_build_array(public.test_uuid(p_child)), 'onlyUnmarked', true, 'status', 'PRESENT'))
$$;
CREATE FUNCTION public.test_scan(p_actor INTEGER, p_request INTEGER, p_child INTEGER) RETURNS JSONB LANGUAGE sql AS $$
    SELECT public.record_attendance_transaction(public.test_uuid(p_actor), jsonb_build_object(
        'requestId', public.test_uuid(p_request), 'occurrenceId', public.test_uuid(301),
        'qrToken', md5('child-' || p_child), 'status', 'PRESENT'))
$$;
CREATE FUNCTION public.test_entrance(p_parent INTEGER, p_request INTEGER, p_child INTEGER) RETURNS JSONB LANGUAGE sql AS $$
    SELECT set_config('request.jwt.claim.sub', public.test_uuid(p_parent)::TEXT, false);
    SELECT public.entrance_checkin(md5('entrance'), public.test_uuid(301), public.test_uuid(p_child), public.test_uuid(p_request));
$$;
CREATE FUNCTION public.test_state(p_child INTEGER) RETURNS TEXT LANGUAGE sql AS $$
    SELECT e.remaining_sessions || '/' || e.sessions_used || '/' || coalesce((SELECT a.status FROM public.attendance a
            WHERE a.child_id = e.child_id AND a.occurrence_id = public.test_uuid(301)), '-')
        FROM public.enrollments e WHERE e.child_id = public.test_uuid(p_child)
$$;
CREATE FUNCTION public.test_age(p_request INTEGER, p_age INTERVAL) RETURNS VOID LANGUAGE plpgsql AS $$
BEGIN
    UPDATE public.attendance_operations SET created_at = now() - p_age WHERE request_id = public.test_uuid(p_request);
    IF NOT FOUND THEN RAISE EXCEPTION 'missing receipt %', p_request; END IF;
END;
$$;

SET session_replication_role = replica;
INSERT INTO auth.users (id, email) SELECT public.test_uuid(v), 'user-' || v || '@local.test' FROM generate_series(1, 6) v;
INSERT INTO public.profiles (id, email, name, role, enabled) VALUES
    (public.test_uuid(1), 'user-1@local.test', 'Antrenor', 'COACH', true),
    (public.test_uuid(2), 'user-2@local.test', 'Club', 'CLUB', true),
    (public.test_uuid(3), 'user-3@local.test', 'Antrenor strain', 'COACH', true),
    (public.test_uuid(4), 'user-4@local.test', 'Parinte', 'PARENT', true),
    (public.test_uuid(5), 'user-5@local.test', 'Admin', 'ADMIN', true),
    (public.test_uuid(6), 'user-6@local.test', 'Parinte strain', 'PARENT', true);
INSERT INTO public.sports (id, code, name) VALUES (public.test_uuid(90), 'SWIM', 'Inot');
INSERT INTO public.locations (id, name, type) VALUES (public.test_uuid(95), 'Bazin', 'POOL');
INSERT INTO public.clubs (id, owner_user_id, name, approved_at) VALUES (public.test_uuid(10), public.test_uuid(2), 'Club', now());
INSERT INTO public.courses (id, name, sport_id, coach_id, location_id, club_id, active) VALUES
    (public.test_uuid(20), 'Curs secret', public.test_uuid(90), public.test_uuid(1), public.test_uuid(95), public.test_uuid(10), true);
INSERT INTO public.course_occurrences (id, course_id, starts_at, ends_at) VALUES
    (public.test_uuid(301), public.test_uuid(20), now() - INTERVAL '10 minutes', now() + INTERVAL '50 minutes');
INSERT INTO public.children (id, parent_id, name, birth_date, qr_token)
    SELECT public.test_uuid(v), public.test_uuid(4), 'Nume ' || v, DATE '2016-01-01', md5('child-' || v) FROM generate_series(401, 420) v;
INSERT INTO public.enrollments (id, kind, entity_id, child_id, status, remaining_sessions, sessions_used)
    SELECT public.test_uuid(v + 100), 'COURSE', public.test_uuid(20), public.test_uuid(v), 'ACTIVE', 5, 0 FROM generate_series(401, 420) v;
INSERT INTO public.coach_entrance_codes (coach_id, token) VALUES (public.test_uuid(1), md5('entrance'));
SET session_replication_role = origin;

SELECT public.test_assert(public.test_mark(1, 1001, 401, 'PRESENT')->>'childName' = 'Nume 401', 'before: coach mark');
SELECT public.test_assert(public.test_scan(1, 1002, 402)->>'childName' = 'Nume 402', 'before: coach scan');
SELECT public.test_assert(public.test_entrance(4, 1003, 403)->>'childName' = 'Nume 403', 'before: parent entrance');
SELECT public.test_assert(public.test_scan(1, 1004, 404)->>'outcome' = 'recorded', 'before: old scan');
SELECT public.test_assert(public.test_mark(2, 1005, 405, 'PRESENT')->>'outcome' = 'recorded', 'before: old club mark');
SELECT public.test_age(1003, INTERVAL '29 days');
SELECT public.test_age(1004, INTERVAL '31 days');
SELECT public.test_age(1005, INTERVAL '90 days');
SELECT public.test_assert((SELECT count(*) = 5 FROM public.attendance_operations WHERE result ? 'childName'), 'before: old receipts hold names');
CREATE TABLE public.test_before AS
    SELECT (SELECT jsonb_agg(a ORDER BY a.id) FROM public.attendance a) AS attendance,
        (SELECT jsonb_agg(a ORDER BY a.id) FROM public.attendance_accounting a) AS accounting,
        (SELECT jsonb_agg(e ORDER BY e.id) FROM public.enrollments e) AS enrollments;

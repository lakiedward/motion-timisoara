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
CREATE FUNCTION public.test_try(p_sql TEXT) RETURNS TEXT LANGUAGE plpgsql AS $$
BEGIN
    EXECUTE p_sql;
    RETURN 'OK';
EXCEPTION WHEN OTHERS THEN
    RETURN SQLSTATE;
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
CREATE FUNCTION public.test_count(p_sql TEXT) RETURNS BIGINT LANGUAGE plpgsql AS $$
DECLARE v_count BIGINT;
BEGIN
    EXECUTE 'WITH q AS (' || p_sql || ') SELECT count(*) FROM q' INTO v_count;
    RETURN v_count;
END;
$$;
CREATE FUNCTION public.test_act_as(p_user INTEGER) RETURNS VOID LANGUAGE sql AS $$
    SELECT set_config('request.jwt.claim.sub', public.test_uuid(p_user)::TEXT, false),
        set_config('request.jwt.claims', jsonb_build_object('sub', public.test_uuid(p_user), 'role', 'authenticated')::TEXT, false);
$$;
CREATE FUNCTION public.test_today() RETURNS DATE LANGUAGE sql STABLE AS $$
    SELECT (now() AT TIME ZONE 'Europe/Bucharest')::DATE
$$;
CREATE FUNCTION public.test_round(p_kind TEXT, p_offer INTEGER, p_parent INTEGER, p_number INTEGER DEFAULT 1) RETURNS UUID
LANGUAGE sql VOLATILE SECURITY DEFINER SET search_path = '' AS $$
    SELECT r.id FROM public.feedback_rounds r
    WHERE r.offer_kind = p_kind AND coalesce(r.camp_id, r.course_id) = public.test_uuid(p_offer)
      AND r.parent_id = public.test_uuid(p_parent) AND r.round_number = p_number
$$;
CREATE FUNCTION public.test_push_event(p_round UUID) RETURNS private.push_events
LANGUAGE sql VOLATILE SECURITY DEFINER SET search_path = '' AS $$
    SELECT e FROM private.push_events e WHERE e.source_type = 'feedback_round' AND e.source_id = p_round
$$;
CREATE FUNCTION public.test_push_payload(p_round UUID, p_user INTEGER) RETURNS JSONB
LANGUAGE sql VOLATILE SECURITY DEFINER SET search_path = '' AS $$
    SELECT private.push_message(public.test_push_event(p_round), public.test_uuid(p_user))
$$;
CREATE FUNCTION public.test_answer(p_kind TEXT, p_offer INTEGER, p_parent INTEGER, p_number INTEGER DEFAULT 1) RETURNS UUID
LANGUAGE sql VOLATILE SECURITY DEFINER SET search_path = '' AS $$
    SELECT a.id FROM public.feedback_answers a WHERE a.round_id = public.test_round(p_kind, p_offer, p_parent, p_number)
$$;
GRANT EXECUTE ON FUNCTION public.test_uuid(INTEGER), public.test_assert(BOOLEAN, TEXT), public.test_try(TEXT),
    public.test_hint(TEXT), public.test_count(TEXT), public.test_act_as(INTEGER), public.test_today(),
    public.test_round(TEXT, INTEGER, INTEGER, INTEGER), public.test_answer(TEXT, INTEGER, INTEGER, INTEGER)
    TO anon, authenticated, service_role;

-- Fixtures ------------------------------------------------------------------------------------------
-- 1 CLUB owner of club A        2 COACH owner of club B       3 COACH member of B, coach of course 2001
-- 4 PARENT P1 (two children)    5 ADMIN                       6 unrelated COACH
-- 7 PARENT P2 (club A offers)   8 PARENT P3 (adult in camp B) 9 COACH with a personal camp and course
-- 10 COACH accepted on camp B   11 COACH invited on camp B    12 PARENT P4 (cancelled enrollment)
-- 13 disabled PARENT            14 COACH of course 2003 (club A)
SET session_replication_role = replica;
INSERT INTO auth.users (id, email)
    SELECT public.test_uuid(v), 'user-' || v || '@local.test' FROM generate_series(1, 14) v;
INSERT INTO public.profiles (id, email, name, role, enabled, deleted_at) VALUES
    (public.test_uuid(1), 'user-1@local.test', 'Club A', 'CLUB', true, NULL),
    (public.test_uuid(2), 'user-2@local.test', 'Antrenor proprietar B', 'COACH', true, NULL),
    (public.test_uuid(3), 'user-3@local.test', 'Antrenor membru B', 'COACH', true, NULL),
    (public.test_uuid(4), 'user-4@local.test', 'Parinte Unu', 'PARENT', true, NULL),
    (public.test_uuid(5), 'user-5@local.test', 'Admin', 'ADMIN', true, NULL),
    (public.test_uuid(6), 'user-6@local.test', 'Antrenor strain', 'COACH', true, NULL),
    (public.test_uuid(7), 'user-7@local.test', 'Parinte Doi', 'PARENT', true, NULL),
    (public.test_uuid(8), 'user-8@local.test', 'Parinte Adult', 'PARENT', true, NULL),
    (public.test_uuid(9), 'user-9@local.test', 'Antrenor independent', 'COACH', true, NULL),
    (public.test_uuid(10), 'user-10@local.test', 'Antrenor tabara', 'COACH', true, NULL),
    (public.test_uuid(11), 'user-11@local.test', 'Antrenor invitat', 'COACH', true, NULL),
    (public.test_uuid(12), 'user-12@local.test', 'Parinte Anulat', 'PARENT', true, NULL),
    (public.test_uuid(13), 'user-13@local.test', 'Parinte Dezactivat', 'PARENT', false, NULL),
    (public.test_uuid(14), 'user-14@local.test', 'Antrenor membru A', 'COACH', true, NULL);
INSERT INTO public.coach_profiles (id, user_id) VALUES
    (public.test_uuid(102), public.test_uuid(2)), (public.test_uuid(103), public.test_uuid(3)),
    (public.test_uuid(106), public.test_uuid(6)), (public.test_uuid(109), public.test_uuid(9)),
    (public.test_uuid(110), public.test_uuid(10)), (public.test_uuid(111), public.test_uuid(11)),
    (public.test_uuid(114), public.test_uuid(14));
INSERT INTO public.sports (id, code, name) VALUES (public.test_uuid(900), 'SWIM', 'Inot');
INSERT INTO public.locations (id, name, type) VALUES (public.test_uuid(950), 'Bazin', 'POOL');
INSERT INTO public.clubs (id, owner_user_id, name, approved_at) VALUES
    (public.test_uuid(1001), public.test_uuid(1), 'Club A', now()),
    (public.test_uuid(1002), public.test_uuid(2), 'Club B', now());
INSERT INTO public.club_coaches (club_id, coach_profile_id) VALUES
    (public.test_uuid(1002), public.test_uuid(102)), (public.test_uuid(1002), public.test_uuid(103)),
    (public.test_uuid(1001), public.test_uuid(114));
INSERT INTO public.camps (id, title, slug, period_start, period_end, club_id, coach_id) VALUES
    (public.test_uuid(7001), 'Tabara B', 'tabara-b', public.test_today() - 5, public.test_today() - 1, public.test_uuid(1002), NULL),
    (public.test_uuid(7002), 'Tabara A', 'tabara-a', public.test_today() - 5, public.test_today() - 1, public.test_uuid(1001), NULL),
    (public.test_uuid(7003), 'Tabara independenta', 'tabara-ind', public.test_today() - 5, public.test_today() - 1, NULL, public.test_uuid(9)),
    (public.test_uuid(7004), 'Tabara in curs', 'tabara-curs', public.test_today() - 1, public.test_today(), public.test_uuid(1002), NULL),
    (public.test_uuid(7005), 'Tabara veche', 'tabara-veche', public.test_today() - 20, public.test_today() - 15, public.test_uuid(1002), NULL),
    (public.test_uuid(7006), 'Tabara ultima zi', 'tabara-ultima', public.test_today() - 20, public.test_today() - 14, public.test_uuid(1002), NULL);
INSERT INTO public.camp_coaches (camp_id, coach_profile_id, status) VALUES
    (public.test_uuid(7001), public.test_uuid(110), 'accepted'),
    (public.test_uuid(7001), public.test_uuid(111), 'invited');
INSERT INTO public.courses (id, name, sport_id, coach_id, location_id, club_id, active) VALUES
    (public.test_uuid(2001), 'Curs B', public.test_uuid(900), public.test_uuid(3), public.test_uuid(950), public.test_uuid(1002), true),
    (public.test_uuid(2002), 'Curs independent', public.test_uuid(900), public.test_uuid(9), public.test_uuid(950), NULL, true),
    (public.test_uuid(2003), 'Curs A', public.test_uuid(900), public.test_uuid(14), public.test_uuid(950), public.test_uuid(1001), true);
INSERT INTO public.children (id, parent_id, name, birth_date, qr_token) VALUES
    (public.test_uuid(4001), public.test_uuid(4), 'Ana', DATE '2016-01-01', md5('qr-4001')),
    (public.test_uuid(4002), public.test_uuid(4), 'Bogdan', DATE '2017-01-01', md5('qr-4002')),
    (public.test_uuid(4004), public.test_uuid(7), 'Dan', DATE '2016-01-01', md5('qr-4004')),
    (public.test_uuid(4005), public.test_uuid(12), 'Elena', DATE '2016-01-01', md5('qr-4005')),
    (public.test_uuid(4006), public.test_uuid(13), 'Filip', DATE '2016-01-01', md5('qr-4006'));
INSERT INTO public.enrollments (id, kind, entity_id, child_id, status) VALUES
    (public.test_uuid(5001), 'CAMP', public.test_uuid(7001), public.test_uuid(4001), 'ACTIVE'),
    (public.test_uuid(5002), 'CAMP', public.test_uuid(7001), public.test_uuid(4002), 'ACTIVE'),
    (public.test_uuid(5003), 'CAMP', public.test_uuid(7002), public.test_uuid(4004), 'ACTIVE'),
    (public.test_uuid(5004), 'CAMP', public.test_uuid(7003), public.test_uuid(4001), 'ACTIVE'),
    (public.test_uuid(5005), 'CAMP', public.test_uuid(7004), public.test_uuid(4001), 'ACTIVE'),
    (public.test_uuid(5006), 'CAMP', public.test_uuid(7005), public.test_uuid(4001), 'ACTIVE'),
    (public.test_uuid(5007), 'CAMP', public.test_uuid(7001), public.test_uuid(4005), 'CANCELLED'),
    (public.test_uuid(5008), 'CAMP', public.test_uuid(7001), public.test_uuid(4006), 'ACTIVE'),
    (public.test_uuid(5009), 'CAMP', public.test_uuid(7006), public.test_uuid(4004), 'PENDING'),
    (public.test_uuid(5101), 'COURSE', public.test_uuid(2001), public.test_uuid(4001), 'ACTIVE'),
    (public.test_uuid(5102), 'COURSE', public.test_uuid(2001), public.test_uuid(4002), 'ACTIVE'),
    (public.test_uuid(5103), 'COURSE', public.test_uuid(2002), public.test_uuid(4001), 'ACTIVE'),
    (public.test_uuid(5104), 'COURSE', public.test_uuid(2003), public.test_uuid(4004), 'ACTIVE');
INSERT INTO public.enrollments (id, kind, entity_id, adult_profile_id, status) VALUES
    (public.test_uuid(5010), 'CAMP', public.test_uuid(7001), public.test_uuid(8), 'ACTIVE');
INSERT INTO public.course_occurrences (id, course_id, starts_at, ends_at)
    SELECT public.test_uuid(c * 100 + v), public.test_uuid(c), now() - make_interval(days => 20 - v), now() - make_interval(days => 20 - v) + INTERVAL '1 hour'
    FROM generate_series(2001, 2003) c, generate_series(1, 8) v;
INSERT INTO public.course_occurrences (id, course_id, starts_at, ends_at) VALUES
    (public.test_uuid(200199), public.test_uuid(2001), now() + INTERVAL '2 days', now() + INTERVAL '2 days 1 hour');
-- Course 2001: Ana present at 1-4, Bogdan present at 3-5 (5 distinct sessions, 7 rows),
-- Ana absent at 7, Ana present at a future session: still below 6.
INSERT INTO public.attendance (occurrence_id, child_id, status)
    SELECT public.test_uuid(200100 + v), public.test_uuid(4001), 'PRESENT' FROM generate_series(1, 4) v;
INSERT INTO public.attendance (occurrence_id, child_id, status)
    SELECT public.test_uuid(200100 + v), public.test_uuid(4002), 'PRESENT' FROM generate_series(3, 5) v;
INSERT INTO public.attendance (occurrence_id, child_id, status) VALUES
    (public.test_uuid(200107), public.test_uuid(4001), 'ABSENT'),
    (public.test_uuid(200199), public.test_uuid(4001), 'PRESENT');
INSERT INTO public.attendance (occurrence_id, child_id, status)
    SELECT public.test_uuid(200200 + v), public.test_uuid(4001), 'PRESENT' FROM generate_series(1, 6) v;
INSERT INTO public.attendance (occurrence_id, child_id, status)
    SELECT public.test_uuid(200300 + v), public.test_uuid(4004), 'PRESENT' FROM generate_series(1, 6) v;
-- Push opt-in and one current Android device for P1 (4) and the adult participant (8).
INSERT INTO auth.sessions (id, user_id) VALUES (public.test_uuid(604), public.test_uuid(4)), (public.test_uuid(608), public.test_uuid(8));
INSERT INTO public.push_preferences (user_id, enabled) VALUES (public.test_uuid(4), true), (public.test_uuid(8), true);
INSERT INTO public.push_devices (id, installation_id, user_id, session_id, token, created_at) VALUES
    (public.test_uuid(704), public.test_uuid(804), public.test_uuid(4), public.test_uuid(604), 'parent-four-token-abcdefghijklmnopqrstuvwxyz', now() - INTERVAL '1 day'),
    (public.test_uuid(708), public.test_uuid(808), public.test_uuid(8), public.test_uuid(608), 'parent-eight-token-abcdefghijklmnopqrstuvwxyz', now() - INTERVAL '1 day');
SET session_replication_role = origin;

-- Schema contract -----------------------------------------------------------------------------------
SELECT public.test_assert((SELECT bool_and(relrowsecurity) FROM pg_class WHERE oid IN ('public.feedback_rounds'::regclass, 'public.feedback_answers'::regclass)), 'RLS is enabled on both tables');
SELECT public.test_assert(NOT has_table_privilege('authenticated', 'public.feedback_answers', 'INSERT')
    AND NOT has_table_privilege('authenticated', 'public.feedback_answers', 'UPDATE')
    AND NOT has_table_privilege('authenticated', 'public.feedback_answers', 'DELETE')
    AND NOT has_table_privilege('authenticated', 'public.feedback_rounds', 'INSERT')
    AND NOT has_table_privilege('authenticated', 'public.feedback_rounds', 'UPDATE')
    AND NOT has_table_privilege('authenticated', 'public.feedback_rounds', 'DELETE')
    AND NOT has_table_privilege('anon', 'public.feedback_answers', 'SELECT')
    AND NOT has_table_privilege('anon', 'public.feedback_rounds', 'SELECT'), 'clients have no direct writes and anon has no table access');
SELECT public.test_assert(NOT has_function_privilege('anon', 'public.list_offer_feedback(text, uuid, boolean)', 'EXECUTE')
    AND NOT has_function_privilege('anon', 'public.submit_feedback_answer(uuid, integer, text, text, text, text)', 'EXECUTE')
    AND NOT has_function_privilege('anon', 'public.my_open_feedback_rounds()', 'EXECUTE')
    AND NOT has_function_privilege('authenticated', 'private.open_due_feedback_rounds()', 'EXECUTE')
    AND NOT has_function_privilege('authenticated', 'private.purge_expired_feedback()', 'EXECUTE')
    AND NOT has_function_privilege('authenticated', 'private.run_daily_feedback_jobs()', 'EXECUTE'), 'anon cannot call the RPCs and clients cannot run the jobs');
SELECT public.test_assert((SELECT count(*) FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname IN ('public', 'private') AND p.proname IN ('my_open_feedback_rounds', 'submit_feedback_answer', 'dismiss_feedback_round',
        'my_feedback_answers', 'list_offer_feedback', 'set_feedback_answer_hidden', 'admin_delete_feedback_answer',
        'caller_feedback_access', 'feedback_row_visible', 'feedback_parent_enrolled', 'require_feedback_parent',
        'open_due_feedback_rounds', 'purge_expired_feedback', 'run_daily_feedback_jobs', 'erase_feedback_of_deleted_profile')
      AND p.prosecdef AND p.proconfig = ARRAY['search_path=""']) = 15, 'every feedback function is SECURITY DEFINER with an empty search_path');
SELECT public.test_assert(EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'feedback-rounds-daily' AND schedule = '15 22 * * *'
    AND command LIKE '%private.run_daily_feedback_jobs()%'), 'the daily job is scheduled');

-- Round job: camps and first course milestone -------------------------------------------------------
SELECT public.test_assert(private.open_due_feedback_rounds() = 6, 'job: first run opens 4 camp rounds and 2 course rounds');
SELECT public.test_assert(private.open_due_feedback_rounds() = 0, 'job: second run is idempotent');
SELECT public.test_assert(public.test_round('CAMP', 7001, 4) IS NOT NULL AND public.test_round('CAMP', 7001, 8) IS NOT NULL
    AND (SELECT count(*) FROM public.feedback_rounds WHERE camp_id = public.test_uuid(7001)) = 2,
    'job: camp B has one round for the parent of two children and one for the adult participant');
SELECT public.test_assert(public.test_round('CAMP', 7001, 12) IS NULL AND public.test_round('CAMP', 7001, 13) IS NULL,
    'job: no round for a cancelled enrollment or a disabled parent');
SELECT public.test_assert(public.test_round('CAMP', 7002, 7) IS NOT NULL AND public.test_round('CAMP', 7003, 4) IS NOT NULL,
    'job: club A camp and the personal camp get rounds');
SELECT public.test_assert(NOT EXISTS (SELECT 1 FROM public.feedback_rounds WHERE camp_id IN (public.test_uuid(7004), public.test_uuid(7005), public.test_uuid(7006))),
    'job: no round for a camp still running, a camp whose window passed or a PENDING enrollment');
SELECT public.test_assert((SELECT opens_at = public.test_today()::TIMESTAMP AT TIME ZONE 'Europe/Bucharest'
        AND closes_at = (public.test_today() + 14)::TIMESTAMP AT TIME ZONE 'Europe/Bucharest'
    FROM public.feedback_rounds WHERE id = public.test_round('CAMP', 7001, 4)), 'job: camp round opens the day after the end, 00:00 Bucharest, for 14 days');
SELECT public.test_assert(public.test_round('COURSE', 2001, 4) IS NULL, 'job: 5 distinct attended sessions (7 attendance rows, plus absent and future) open no course round');
SELECT public.test_assert(public.test_round('COURSE', 2002, 4) IS NOT NULL AND public.test_round('COURSE', 2003, 7) IS NOT NULL,
    'job: 6 attended sessions open course round 1');
SELECT public.test_assert((SELECT closes_at - opens_at = INTERVAL '14 days' AND opens_at <= now() FROM public.feedback_rounds
    WHERE id = public.test_round('COURSE', 2002, 4)), 'job: course round is open for 14 days');
SET session_replication_role = replica;
INSERT INTO public.attendance (occurrence_id, child_id, status) VALUES (public.test_uuid(200106), public.test_uuid(4002), 'PRESENT');
SET session_replication_role = origin;
SELECT public.test_assert(private.open_due_feedback_rounds() = 1, 'job: the 6th distinct session of either child opens one round');
SELECT public.test_assert(public.test_round('COURSE', 2001, 4) IS NOT NULL, 'job: that round is course round 1 for the parent');
SELECT public.test_assert(private.open_due_feedback_rounds() = 0 AND public.test_round('COURSE', 2001, 4, 2) IS NULL,
    'job: no second course round before 3 months');

-- Push when a round opens (00175) -------------------------------------------------------------------
SELECT public.test_assert((SELECT count(*) FROM private.push_events WHERE source_type = 'feedback_round') = 7
    AND (SELECT count(DISTINCT source_id) FROM private.push_events WHERE source_type = 'feedback_round') = 7
    AND NOT EXISTS (SELECT 1 FROM public.feedback_rounds r WHERE (public.test_push_event(r.id)).id IS NULL),
    'push: exactly one event per round after four job runs (idempotent runs add no duplicate)');
SELECT public.test_assert((SELECT bool_and((not_before AT TIME ZONE 'Europe/Bucharest')::TIME >= TIME '10:00'
        AND (not_before AT TIME ZONE 'Europe/Bucharest')::TIME < TIME '20:00'
        AND expires_at <= not_before + INTERVAL '24 hours' AND expanded_at IS NULL AND cancelled_at IS NULL)
    FROM private.push_events WHERE source_type = 'feedback_round'), 'push: held to 10:00-20:00 Bucharest and expires within 24 hours');
SELECT public.test_assert((SELECT count(*) FROM private.push_events WHERE source_type <> 'feedback_round') = 0, 'push: no other push event in this test');
SELECT public.test_assert((SELECT prosecdef AND proconfig = ARRAY['search_path=""'] FROM pg_proc WHERE oid = 'private.capture_feedback_round_push()'::regprocedure)
    AND (SELECT prosecdef AND proconfig = ARRAY['search_path=""'] FROM pg_proc WHERE oid = 'private.feedback_push_message(private.push_events, uuid)'::regprocedure)
    AND NOT has_function_privilege('authenticated', 'private.feedback_push_message(private.push_events, uuid)', 'EXECUTE')
    AND NOT has_function_privilege('authenticated', 'private.capture_feedback_round_push()', 'EXECUTE'),
    'push: new functions are SECURITY DEFINER with an empty search_path and not callable by clients');
UPDATE private.push_events SET not_before = now() - INTERVAL '1 minute', expires_at = now() + INTERVAL '23 hours'
    WHERE source_type = 'feedback_round';
SELECT public.test_assert((SELECT p ->> 'kind' = 'feedback' AND p ->> 'entityId' = public.test_round('CAMP', 7003, 4)::TEXT
        AND p ->> 'path' = '/account/pareri/' || public.test_round('CAMP', 7003, 4)::TEXT
        AND p ->> 'body' = 'Cum a fost tabăra Tabara independenta? Spune-ne în 1 minut.'
        AND p::TEXT NOT LIKE '%Ana%' AND p ->> 'expiresAt' ~ '^[0-9]{13}$'
    FROM public.test_push_payload(public.test_round('CAMP', 7003, 4), 4) p), 'push: camp payload opens the form of that round and names the camp, not the child');
SELECT public.test_assert((SELECT p ->> 'body' = 'Cum merge cursul Curs independent? Spune-ne în 1 minut.'
    FROM public.test_push_payload(public.test_round('COURSE', 2002, 4), 4) p), 'push: course payload names the course');
UPDATE public.camps SET title = repeat(U&'\+01F600', 150)
    WHERE id = (SELECT camp_id FROM public.feedback_rounds WHERE id = public.test_round('CAMP', 7003, 4));
SELECT public.test_assert((SELECT char_length(p ->> 'body')
        + (SELECT count(*) FROM string_to_table(p ->> 'body', NULL) ch WHERE ascii(ch) > 65535) <= 200
        AND p ->> 'body' = 'Cum a fost tabăra ' || repeat(U&'\+01F600', 59) || '…? Spune-ne în 1 minut.'
    FROM public.test_push_payload(public.test_round('CAMP', 7003, 4), 4) p), 'push: an emoji title is cut so the body fits the 200 UTF-16 units of dispatch-push');
UPDATE public.camps SET title = 'Tabara de vara pentru copii pasionati de inot si ciclism pentru toata familia'
    WHERE id = (SELECT camp_id FROM public.feedback_rounds WHERE id = public.test_round('CAMP', 7003, 4));
SELECT public.test_assert((SELECT p ->> 'body' = 'Cum a fost tabăra Tabara de vara pentru copii pasionati de inot si ciclism…? Spune-ne în 1 minut.'
    FROM public.test_push_payload(public.test_round('CAMP', 7003, 4), 4) p), 'push: a long name is cut at the last whole word, with no space before the question mark');
UPDATE public.camps SET title = 'Tabara de vara pentru copii pasionati de inot si ciclism - mare si munte'
    WHERE id = (SELECT camp_id FROM public.feedback_rounds WHERE id = public.test_round('CAMP', 7003, 4));
SELECT public.test_assert((SELECT p ->> 'body' = 'Cum a fost tabăra Tabara de vara pentru copii pasionati de inot si ciclism…? Spune-ne în 1 minut.'
    FROM public.test_push_payload(public.test_round('CAMP', 7003, 4), 4) p), 'push: punctuation left at the cut is dropped');
UPDATE public.camps SET title = repeat('a', 70)
    WHERE id = (SELECT camp_id FROM public.feedback_rounds WHERE id = public.test_round('CAMP', 7003, 4));
SELECT public.test_assert((SELECT p ->> 'body' = 'Cum a fost tabăra ' || repeat('a', 59) || '…? Spune-ne în 1 minut.'
    FROM public.test_push_payload(public.test_round('CAMP', 7003, 4), 4) p), 'push: one very long word is cut at 59 characters');
UPDATE public.camps SET title = repeat('b', 60)
    WHERE id = (SELECT camp_id FROM public.feedback_rounds WHERE id = public.test_round('CAMP', 7003, 4));
SELECT public.test_assert((SELECT p ->> 'body' = 'Cum a fost tabăra ' || repeat('b', 60) || '? Spune-ne în 1 minut.'
    FROM public.test_push_payload(public.test_round('CAMP', 7003, 4), 4) p), 'push: a name of exactly 60 characters is not cut');
UPDATE public.courses SET name = E'  Curs\n de   inot  '
    WHERE id = (SELECT course_id FROM public.feedback_rounds WHERE id = public.test_round('COURSE', 2002, 4));
SELECT public.test_assert((SELECT p ->> 'body' = 'Cum merge cursul Curs de inot? Spune-ne în 1 minut.'
    FROM public.test_push_payload(public.test_round('COURSE', 2002, 4), 4) p), 'push: runs of white space in the name become one space');
UPDATE public.courses SET name = 'Curs independent'
    WHERE id = (SELECT course_id FROM public.feedback_rounds WHERE id = public.test_round('COURSE', 2002, 4));
UPDATE public.camps SET title = 'Tabara independenta'
    WHERE id = (SELECT camp_id FROM public.feedback_rounds WHERE id = public.test_round('CAMP', 7003, 4));
SELECT public.test_assert(public.test_push_payload(public.test_round('CAMP', 7003, 4), 7) IS NULL, 'push: a round is never sent to another parent');
SELECT public.test_assert(public.test_push_payload(public.test_round('CAMP', 7001, 8), 8) IS NOT NULL, 'push: the adult participant is eligible');

-- Parent: open rounds -------------------------------------------------------------------------------
SET ROLE authenticated;
SELECT public.test_act_as(4);
SELECT public.test_assert(public.test_count('SELECT * FROM public.my_open_feedback_rounds()') = 4, 'P1 sees his 4 open rounds');
SELECT public.test_assert((SELECT child_names = ARRAY['Ana', 'Bogdan'] AND offer_title = 'Tabara B' AND offer_kind = 'CAMP'
    FROM public.my_open_feedback_rounds() WHERE offer_id = public.test_uuid(7001)), 'P1 open round lists the offer title and both children');
SELECT public.test_assert(public.test_count('SELECT * FROM public.feedback_rounds') = 4, 'P1 reads only his own rounds from the table');
SELECT public.test_act_as(8);
SELECT public.test_assert((SELECT count(*) = 1 AND bool_and(child_names = '{}') FROM public.my_open_feedback_rounds()), 'adult participant sees one round without child names');

-- Parent: submit rules ------------------------------------------------------------------------------
SELECT public.test_act_as(4);
SELECT public.test_assert(public.test_hint(format('SELECT public.submit_feedback_answer(%L, 0)', public.test_round('CAMP', 7001, 4))) = '22023/feedback_invalid_score', 'submit: score 0 is refused');
SELECT public.test_assert(public.test_hint(format('SELECT public.submit_feedback_answer(%L, 6)', public.test_round('CAMP', 7001, 4))) = '22023/feedback_invalid_score', 'submit: score 6 is refused');
SELECT public.test_assert(public.test_hint(format('SELECT public.submit_feedback_answer(%L, NULL)', public.test_round('CAMP', 7001, 4))) = '22023/feedback_invalid_score', 'submit: a missing score is refused');
SELECT public.test_assert(public.test_hint(format('SELECT public.submit_feedback_answer(%L, 5, %L)', public.test_round('CAMP', 7001, 4), repeat('a', 501))) = '22023/feedback_text_too_long', 'submit: 501 characters are refused');
SELECT public.test_assert(public.test_hint(format('SELECT public.submit_feedback_answer(%L, 5, NULL, NULL, %L)', public.test_round('CAMP', 7001, 4), 'valoare')) = '22023/feedback_invalid_field', 'submit: a camp has no value question');
SELECT public.test_assert(public.test_hint(format('SELECT public.submit_feedback_answer(%L, 5, NULL, NULL, NULL, %L)', public.test_round('CAMP', 7001, 4), 'MAYBE')) = '22023/feedback_invalid_field', 'submit: unknown recommendation is refused');
SELECT public.test_assert(public.test_hint(format('SELECT public.submit_feedback_answer(%L, 4, NULL, NULL, NULL, %L)', public.test_round('COURSE', 2002, 4), 'YES')) = '22023/feedback_invalid_field', 'submit: a course has no recommendation question');
SELECT public.test_assert(public.test_hint(format('SELECT public.submit_feedback_answer(%L, 4, %L)', public.test_round('COURSE', 2002, 4), 'bine')) = '22023/feedback_invalid_field', 'submit: a course has no "what went well" question');
SELECT public.test_assert(public.test_try(format('SELECT public.submit_feedback_answer(%L, 5, %L, %L, %L, %L)', public.test_round('CAMP', 7001, 4),
    '  ' || repeat('b', 500) || E'\n', '   ', NULL, 'YES')) = 'OK', 'submit: P1 answers the camp (500 characters after trimming)');
SELECT public.test_assert(public.test_hint(format('SELECT public.submit_feedback_answer(%L, 4)', public.test_round('CAMP', 7001, 4))) = '23505/feedback_already_sent', 'submit: a second answer for the same round is refused');
SELECT public.test_assert(public.test_count('SELECT * FROM public.my_open_feedback_rounds()') = 3, 'submit: the answered round leaves the open list');
SELECT public.test_assert((SELECT liked_text = repeat('b', 500) AND change_text IS NULL AND would_recommend = 'YES' AND score = 5
    FROM public.my_feedback_answers() WHERE offer_id = public.test_uuid(7001)), 'submit: texts are trimmed and blanks become NULL');
SELECT public.test_assert(public.test_try(format('SELECT public.submit_feedback_answer(%L, 2, NULL, %L)', public.test_round('COURSE', 2001, 4), 'mai multe exercitii')) = 'OK', 'submit: P1 answers course B round 1');
SELECT public.test_act_as(7);
SELECT public.test_assert(public.test_hint(format('SELECT public.submit_feedback_answer(%L, 5)', public.test_round('COURSE', 2002, 4))) = 'PT404/feedback_round_not_found', 'submit: another parent''s round is not found');
SELECT public.test_assert(public.test_try(format('SELECT public.submit_feedback_answer(%L, 2)', public.test_round('CAMP', 7002, 7))) = 'OK', 'submit: P2 answers camp A');
SELECT public.test_assert(public.test_try(format('SELECT public.submit_feedback_answer(%L, 4, NULL, %L, %L)', public.test_round('COURSE', 2003, 7), 'program', 'video')) = 'OK', 'submit: P2 answers course A');
SELECT public.test_act_as(8);
SELECT public.test_assert(public.test_try(format('SELECT public.submit_feedback_answer(%L, 3, NULL, %L, NULL, %L)', public.test_round('CAMP', 7001, 8), 'mancarea', 'UNSURE')) = 'OK', 'submit: the adult participant answers camp B');
SELECT public.test_act_as(3);
SELECT public.test_assert(public.test_hint(format('SELECT public.submit_feedback_answer(%L, 5)', public.test_round('COURSE', 2002, 4))) = '42501/feedback_parent_only', 'submit: a coach cannot answer');
SELECT public.test_act_as(5);
SELECT public.test_assert(public.test_hint(format('SELECT public.submit_feedback_answer(%L, 5)', public.test_round('COURSE', 2002, 4))) = '42501/feedback_parent_only', 'submit: an admin cannot answer');
SELECT public.test_act_as(13);
SELECT public.test_assert(public.test_hint('SELECT * FROM public.my_open_feedback_rounds()') = '42501/feedback_parent_only', 'a disabled parent gets nothing');
RESET ROLE;

-- Window and enrollment checks on rounds placed by hand.
INSERT INTO public.feedback_rounds (id, offer_kind, course_id, parent_id, round_number, opens_at, closes_at) VALUES
    (public.test_uuid(9901), 'COURSE', public.test_uuid(2002), public.test_uuid(4), 98, now() + INTERVAL '1 day', now() + INTERVAL '15 days'),
    (public.test_uuid(9902), 'COURSE', public.test_uuid(2002), public.test_uuid(4), 99, now() - INTERVAL '30 days', now() - INTERVAL '16 days');
INSERT INTO public.feedback_rounds (id, offer_kind, camp_id, parent_id, round_number, opens_at, closes_at) VALUES
    (public.test_uuid(9903), 'CAMP', public.test_uuid(7001), public.test_uuid(12), 1, now() - INTERVAL '1 hour', now() + INTERVAL '14 days');
SELECT public.test_assert((public.test_push_event(public.test_uuid(9902))).id IS NULL, 'push: a round that is already closed gets no event');
SELECT public.test_assert((SELECT not_before >= now() + INTERVAL '1 day' - INTERVAL '1 minute' FROM private.push_events
    WHERE source_type = 'feedback_round' AND source_id = public.test_uuid(9901)), 'push: a round that opens later is not sent before it opens');
SET ROLE authenticated;
SELECT public.test_act_as(4);
SELECT public.test_assert(public.test_hint(format('SELECT public.submit_feedback_answer(%L, 5)', public.test_uuid(9901))) = 'P0001/feedback_not_open', 'submit: a round that has not opened is refused');
SELECT public.test_assert(public.test_hint(format('SELECT public.submit_feedback_answer(%L, 5)', public.test_uuid(9902))) = 'P0001/feedback_closed', 'submit: a closed round is refused');
SELECT public.test_assert(public.test_count('SELECT * FROM public.my_open_feedback_rounds()') = 2, 'not-open and closed rounds are not listed');
SELECT public.test_act_as(12);
SELECT public.test_assert(public.test_hint(format('SELECT public.submit_feedback_answer(%L, 5)', public.test_uuid(9903))) = '42501/feedback_not_enrolled', 'submit: a parent without an ACTIVE enrollment is refused');
SELECT public.test_assert(public.test_count('SELECT * FROM public.my_open_feedback_rounds()') = 0, 'a parent without an ACTIVE enrollment sees no open round');
RESET ROLE;
DELETE FROM public.feedback_rounds WHERE id IN (public.test_uuid(9901), public.test_uuid(9902), public.test_uuid(9903));

-- Dismiss ("Nu acum").
SET ROLE authenticated;
SELECT public.test_act_as(7);
SELECT public.test_assert(public.test_hint(format('SELECT public.dismiss_feedback_round(%L)', public.test_round('COURSE', 2002, 4))) = 'PT404/feedback_round_not_found', 'dismiss: another parent''s round is not found');
SELECT public.test_act_as(4);
SELECT public.test_assert(public.test_try(format('SELECT public.dismiss_feedback_round(%L)', public.test_round('COURSE', 2002, 4))) = 'OK', 'dismiss: P1 dismisses the personal course round');
SELECT public.test_assert(public.test_count('SELECT * FROM public.my_open_feedback_rounds()') = 1, 'dismiss: the round does not come back in the same round');
RESET ROLE;
SELECT public.test_assert(public.test_push_payload(public.test_round('COURSE', 2002, 4), 4) IS NULL, 'push: a dismissed round is not sent');
SET ROLE authenticated;
SELECT public.test_act_as(4);
SELECT public.test_assert(public.test_try(format('SELECT public.submit_feedback_answer(%L, 4, NULL, %L, %L)', public.test_round('COURSE', 2002, 4), 'orar', 'concursuri')) = 'OK', 'dismiss: a dismissed round can still be answered');
RESET ROLE;
SELECT public.test_assert(private.open_due_feedback_rounds() = 0, 'job: dismissing does not create a new round');
SELECT public.test_assert(public.test_push_payload(public.test_round('CAMP', 7001, 4), 4) IS NULL
    AND public.test_push_payload(public.test_round('CAMP', 7001, 8), 8) IS NULL, 'push: an answered round is not sent');
DO $$ DECLARE c JSONB; p JSONB; BEGIN
    c := public.claim_push_deliveries(50);
    PERFORM public.test_assert(jsonb_array_length(c) = 1, 'push: one delivery, only for the open, unanswered, not dismissed round');
    p := public.prepare_push_delivery((c -> 0 ->> 'deliveryId')::UUID, (c -> 0 ->> 'leaseId')::UUID);
    PERFORM public.test_assert(p -> 'data' ->> 'path' = '/account/pareri/' || public.test_round('CAMP', 7003, 4)::TEXT
        AND p -> 'data' ->> 'bindingId' = public.test_uuid(704)::TEXT AND p ->> 'platform' = 'android', 'push: the delivery goes to P1''s device with the form path');
    PERFORM public.finish_push_delivery((c -> 0 ->> 'deliveryId')::UUID, (c -> 0 ->> 'leaseId')::UUID, 'sent', 'FCM_ACCEPTED');
    PERFORM public.test_assert(jsonb_array_length(public.claim_push_deliveries(50)) = 0, 'push: a sent round is not sent again');
END $$;

-- Course cadence: round 2 three months after round 1.
UPDATE public.feedback_rounds SET opens_at = now() - INTERVAL '3 months 1 day', closes_at = now() - INTERVAL '3 months 1 day' + INTERVAL '14 days'
    WHERE id = public.test_round('COURSE', 2001, 4);
UPDATE public.feedback_rounds SET opens_at = now() - INTERVAL '4 months', closes_at = now() - INTERVAL '4 months' + INTERVAL '14 days'
    WHERE id = public.test_round('COURSE', 2003, 7);
UPDATE public.enrollments SET status = 'CANCELLED' WHERE id = public.test_uuid(5104);
SELECT public.test_assert(private.open_due_feedback_rounds() = 1, 'job: one round is due 3 months after course round 1');
SELECT public.test_assert(public.test_round('COURSE', 2001, 4, 2) IS NOT NULL, 'job: course round 2 opens 3 months after round 1 while enrolled');
SELECT public.test_assert(public.test_round('COURSE', 2003, 7, 2) IS NULL, 'job: no new course round after the enrollment is cancelled');
SELECT public.test_assert(private.open_due_feedback_rounds() = 0, 'job: round 2 is idempotent');
SELECT public.test_assert((SELECT count(*) FROM private.push_events e JOIN public.feedback_rounds r ON r.id = e.source_id
        WHERE e.source_type = 'feedback_round') = (SELECT count(*) FROM public.feedback_rounds)
    AND (SELECT count(*) FROM public.feedback_rounds) = 8
    AND (public.test_push_event(public.test_round('COURSE', 2001, 4, 2))).id IS NOT NULL, 'push: course round 2 gets its own single event');
UPDATE public.push_preferences SET enabled = false WHERE user_id = public.test_uuid(4);
UPDATE private.push_events SET not_before = now() - INTERVAL '1 minute', expires_at = now() + INTERVAL '23 hours'
    WHERE source_type = 'feedback_round' AND source_id = public.test_round('COURSE', 2001, 4, 2);
SELECT public.test_assert(jsonb_array_length(public.claim_push_deliveries(50)) = 0, 'push: a parent who turned push off gets no delivery');
UPDATE public.push_preferences SET enabled = true WHERE user_id = public.test_uuid(4);
SET ROLE authenticated;
SELECT public.test_act_as(4);
SELECT public.test_assert(public.test_try(format('SELECT public.submit_feedback_answer(%L, 4, NULL, %L)', public.test_round('COURSE', 2001, 4, 2), 'mai bine')) = 'OK', 'submit: P1 answers course B round 2');
SELECT public.test_assert(public.test_count('SELECT * FROM public.my_feedback_answers()') = 4, 'P1 reads his 4 answers');
SELECT public.test_assert(public.test_count('SELECT * FROM public.feedback_answers') = 4, 'P1 reads only his own answers from the table');

-- Organizer readers ---------------------------------------------------------------------------------
SELECT public.test_act_as(2);
SELECT public.test_assert((SELECT count(*) = 2 AND bool_and(can_moderate) AND bool_and(offer_answer_count = 2) AND bool_and(offer_average_score = 4.00)
        AND array_agg(parent_name ORDER BY parent_name) = ARRAY['Parinte Adult', 'Parinte Unu']
    FROM public.list_offer_feedback('CAMP', public.test_uuid(7001))), 'COACH owner of club B reads camp B with parent names and the average');
SELECT public.test_assert((SELECT count(*) = 2 AND bool_and(can_moderate) AND bool_and(offer_average_score = 3.00)
        AND bool_and(round_answer_count = 1) AND array_agg(round_average_score ORDER BY round_number) = ARRAY[2.00, 4.00]::NUMERIC[]
    FROM public.list_offer_feedback('COURSE', public.test_uuid(2001))), 'COACH owner of club B reads course B per round');
SELECT public.test_assert(public.test_hint($$SELECT * FROM public.list_offer_feedback('CAMP', public.test_uuid(7002))$$) = '42501/feedback_forbidden', 'COACH owner of club B cannot read club A');
SELECT public.test_assert(public.test_count('SELECT * FROM public.feedback_answers') = 4, 'COACH owner of club B reads the 4 club B answers from the table');
SELECT public.test_act_as(1);
SELECT public.test_assert((SELECT count(*) = 1 AND bool_and(can_moderate) AND bool_and(parent_name = 'Parinte Doi') FROM public.list_offer_feedback('CAMP', public.test_uuid(7002))), 'CLUB owner reads his camp');
SELECT public.test_assert((SELECT count(*) = 1 FROM public.list_offer_feedback('COURSE', public.test_uuid(2003))), 'CLUB owner reads his course');
SELECT public.test_assert(public.test_hint($$SELECT * FROM public.list_offer_feedback('CAMP', public.test_uuid(7001))$$) = '42501/feedback_forbidden', 'CLUB owner cannot read club B');
SELECT public.test_assert(public.test_count('SELECT * FROM public.feedback_answers') = 2 AND public.test_count('SELECT * FROM public.feedback_rounds') = 2, 'CLUB owner reads only club A rows from the tables');
SELECT public.test_act_as(3);
SELECT public.test_assert((SELECT count(*) = 2 AND NOT bool_or(can_moderate) AND count(parent_name) = 0 AND bool_and(score IS NOT NULL) FROM public.list_offer_feedback('COURSE', public.test_uuid(2001))), 'assigned course coach reads his course without moderation or parent names');
SELECT public.test_assert(public.test_count('SELECT * FROM public.feedback_answers') = 0 AND public.test_count('SELECT * FROM public.feedback_rounds') = 0, 'assigned course coach reads no parent id from the tables');
SELECT public.test_assert(public.test_hint($$SELECT * FROM public.list_offer_feedback('CAMP', public.test_uuid(7001))$$) = '42501/feedback_forbidden', 'member coach of club B cannot read a club camp he is not on');
SELECT public.test_act_as(14);
SELECT public.test_assert((SELECT count(*) = 1 AND NOT bool_or(can_moderate) AND count(parent_name) = 0 FROM public.list_offer_feedback('COURSE', public.test_uuid(2003))), 'assigned coach of a club A course reads it without the parent name');
SELECT public.test_act_as(10);
SELECT public.test_assert((SELECT count(*) = 2 AND NOT bool_or(can_moderate) AND count(parent_name) = 0 AND bool_and(offer_average_score = 4.00) FROM public.list_offer_feedback('CAMP', public.test_uuid(7001))), 'accepted camp coach reads the camp without moderation or parent names');
SELECT public.test_assert(public.test_count('SELECT * FROM public.feedback_answers') = 0 AND public.test_count('SELECT * FROM public.feedback_rounds') = 0, 'accepted camp coach reads no parent id from the tables');
SELECT public.test_act_as(11);
SELECT public.test_assert(public.test_hint($$SELECT * FROM public.list_offer_feedback('CAMP', public.test_uuid(7001))$$) = '42501/feedback_forbidden', 'invited camp coach cannot read');
SELECT public.test_act_as(9);
SELECT public.test_assert((SELECT count(*) = 1 AND bool_and(can_moderate) AND bool_and(parent_name = 'Parinte Unu') FROM public.list_offer_feedback('COURSE', public.test_uuid(2002))), 'independent coach owns and reads his course with the parent name');
SELECT public.test_assert(public.test_count($$SELECT * FROM public.list_offer_feedback('CAMP', public.test_uuid(7003))$$) = 0, 'independent coach reads his camp (no answers yet)');
SELECT public.test_act_as(6);
SELECT public.test_assert(public.test_hint($$SELECT * FROM public.list_offer_feedback('CAMP', public.test_uuid(7001))$$) = '42501/feedback_forbidden'
    AND public.test_hint($$SELECT * FROM public.list_offer_feedback('COURSE', public.test_uuid(2002))$$) = '42501/feedback_forbidden', 'unrelated coach cannot read');
SELECT public.test_assert(public.test_count('SELECT * FROM public.feedback_answers') = 0 AND public.test_count('SELECT * FROM public.feedback_rounds') = 0, 'unrelated coach reads no rows from the tables');
SELECT public.test_act_as(7);
SELECT public.test_assert(public.test_hint($$SELECT * FROM public.list_offer_feedback('CAMP', public.test_uuid(7002))$$) = '42501/feedback_forbidden', 'a parent cannot use the organizer list, even for his own offer');
SELECT public.test_assert(public.test_count('SELECT * FROM public.feedback_answers') = 2, 'P2 reads only his own answers');
SELECT public.test_act_as(5);
SELECT public.test_assert((SELECT count(*) = 2 AND bool_and(can_moderate) AND count(parent_name) = 2 FROM public.list_offer_feedback('CAMP', public.test_uuid(7001))), 'admin reads camp B with parent names');
SELECT public.test_assert(public.test_count('SELECT * FROM public.feedback_answers') = 7, 'admin reads every answer');
SELECT public.test_assert(public.test_hint($$SELECT * FROM public.list_offer_feedback('OTHER', public.test_uuid(7001))$$) = '22023/invalid_request', 'an unknown offer kind is refused');
RESET ROLE;
SET ROLE anon;
SELECT set_config('request.jwt.claim.sub', '', false), set_config('request.jwt.claims', '', false);
SELECT public.test_assert(public.test_try($$SELECT * FROM public.list_offer_feedback('CAMP', public.test_uuid(7001))$$) = '42501'
    AND public.test_try('SELECT * FROM public.my_open_feedback_rounds()') = '42501'
    AND public.test_try('SELECT * FROM public.my_feedback_answers()') = '42501'
    AND public.test_try(format('SELECT public.submit_feedback_answer(%L, 5)', public.test_uuid(1))) = '42501'
    AND public.test_try('SELECT * FROM public.feedback_answers') = '42501'
    AND public.test_try('SELECT * FROM public.feedback_rounds') = '42501', 'anon gets nothing');
RESET ROLE;
SET ROLE authenticated;
SELECT public.test_act_as(4);
SELECT public.test_assert(public.test_try(format('INSERT INTO public.feedback_answers (round_id, parent_id, score) VALUES (%L, %L, 5)',
    public.test_round('CAMP', 7003, 4), public.test_uuid(4))) = '42501', 'a parent cannot insert into the table directly');
SELECT public.test_assert(public.test_try(format('UPDATE public.feedback_answers SET score = 1 WHERE id = %L', public.test_answer('CAMP', 7001, 4))) = '42501', 'a parent cannot edit an answer');

-- Moderation ----------------------------------------------------------------------------------------
SELECT public.test_act_as(10);
SELECT public.test_assert(public.test_hint(format('SELECT public.set_feedback_answer_hidden(%L, true)', public.test_answer('CAMP', 7001, 8))) = '42501/feedback_forbidden', 'assigned camp coach cannot hide');
SELECT public.test_act_as(1);
SELECT public.test_assert(public.test_hint(format('SELECT public.set_feedback_answer_hidden(%L, true)', public.test_answer('CAMP', 7001, 8))) = '42501/feedback_forbidden', 'another club cannot hide');
SELECT public.test_act_as(2);
SELECT public.test_assert(public.test_try(format('SELECT public.set_feedback_answer_hidden(%L, true)', public.test_answer('CAMP', 7001, 8))) = 'OK', 'club owner hides an answer');
SELECT public.test_assert(public.test_hint(format('SELECT public.set_feedback_answer_hidden(%L, true)', public.test_uuid(1))) = 'PT404/feedback_answer_not_found', 'hiding an unknown answer reports not found');
RESET ROLE;
CREATE TEMP TABLE test_hidden_snapshot AS
    SELECT hidden_at, hidden_by FROM public.feedback_answers WHERE id = public.test_answer('CAMP', 7001, 8);
SELECT public.test_assert((SELECT hidden_by = public.test_uuid(2) AND hidden_at IS NOT NULL FROM test_hidden_snapshot), 'the hide records who hid the answer');
SET ROLE authenticated;
SELECT public.test_act_as(2);
SELECT public.test_assert(current_user = 'authenticated'
    AND public.test_try(format('SELECT public.set_feedback_answer_hidden(%L, true)', public.test_answer('CAMP', 7001, 8))) = 'OK', 'hiding again is accepted (as authenticated)');
RESET ROLE;
SELECT public.test_assert((SELECT a.hidden_at = s.hidden_at FROM public.feedback_answers a, test_hidden_snapshot s WHERE a.id = public.test_answer('CAMP', 7001, 8)), 'hiding again changes nothing');
SET ROLE authenticated;
SELECT public.test_act_as(2);
SELECT public.test_assert((SELECT count(*) = 1 AND bool_and(offer_answer_count = 1) AND bool_and(offer_average_score = 5.00) FROM public.list_offer_feedback('CAMP', public.test_uuid(7001))), 'hidden answer leaves the list and the average');
SELECT public.test_assert((SELECT count(*) = 2 AND count(hidden_at) = 1 FROM public.list_offer_feedback('CAMP', public.test_uuid(7001), true)), 'the owner can list hidden answers');
SELECT public.test_act_as(10);
SELECT public.test_assert(public.test_count($$SELECT * FROM public.list_offer_feedback('CAMP', public.test_uuid(7001), true)$$) = 1, 'assigned coach does not see hidden answers');
SELECT public.test_assert(public.test_count('SELECT * FROM public.feedback_answers') = 0, 'assigned coach does not read hidden answers from the table either');
SELECT public.test_act_as(8);
SELECT public.test_assert(public.test_count('SELECT * FROM public.my_feedback_answers()') = 1, 'the parent still reads his hidden answer');
SELECT public.test_act_as(2);
SELECT public.test_assert(public.test_try(format('SELECT public.set_feedback_answer_hidden(%L, false)', public.test_answer('CAMP', 7001, 8))) = 'OK'
    AND public.test_count($$SELECT * FROM public.list_offer_feedback('CAMP', public.test_uuid(7001))$$) = 2, 'club owner shows it again');
SELECT public.test_act_as(1);
SELECT public.test_assert(public.test_hint(format('SELECT public.admin_delete_feedback_answer(%L)', public.test_answer('CAMP', 7002, 7))) = '42501/feedback_forbidden', 'an organizer cannot delete');
SELECT public.test_act_as(5);
SELECT public.test_assert(public.test_try(format('SELECT public.set_feedback_answer_hidden(%L, true)', public.test_answer('COURSE', 2003, 7))) = 'OK', 'admin hides an answer');
SELECT public.test_assert(public.test_try(format('SELECT public.set_feedback_answer_hidden(%L, true)', public.test_answer('COURSE', 2003, 7))) = 'OK', 'admin hiding again is accepted');
SELECT public.test_assert(public.test_try(format('SELECT public.set_feedback_answer_hidden(%L, false)', public.test_answer('CAMP', 7001, 8))) = 'OK', 'admin showing a visible answer is accepted');
SELECT public.test_assert(public.test_try(format('SELECT public.admin_delete_feedback_answer(%L)', public.test_answer('CAMP', 7002, 7))) = 'OK', 'admin deletes an answer');
SELECT public.test_assert(public.test_hint(format('SELECT public.admin_delete_feedback_answer(%L)', public.test_uuid(1))) = 'PT404/feedback_answer_not_found', 'deleting an unknown answer reports not found');
RESET ROLE;
SELECT public.test_assert(public.test_answer('CAMP', 7002, 7) IS NULL AND public.test_round('CAMP', 7002, 7) IS NOT NULL, 'the delete removes the answer, not the round');
SELECT public.test_assert((SELECT count(*) FROM public.audit_logs WHERE action IN ('feedback_answer.hide', 'feedback_answer.delete')
    AND actor_user_id = public.test_uuid(5) AND target_entity_type = 'feedback_answers') = 2, 'admin moderation is written to the audit log');
SELECT public.test_assert(NOT EXISTS (SELECT 1 FROM public.audit_logs WHERE action = 'feedback_answer.unhide'), 'no-op moderation is not written to the audit log');
SELECT public.test_assert((SELECT bool_and(metadata ->> 'offer_id' IS NOT NULL AND metadata ->> 'round_id' IS NOT NULL AND metadata ->> 'offer_kind' IN ('CAMP', 'COURSE'))
    FROM public.audit_logs WHERE action IN ('feedback_answer.hide', 'feedback_answer.delete')), 'audit entries keep the offer and round, not the text');
SELECT public.test_assert((SELECT hidden_by = public.test_uuid(5) FROM public.feedback_answers WHERE id = public.test_answer('COURSE', 2003, 7)), 'the admin hide records the admin');
SELECT public.test_assert(NOT EXISTS (SELECT 1 FROM public.audit_logs WHERE actor_user_id = public.test_uuid(2)), 'organizer hides are not admin audit entries');

SELECT set_config('request.jwt.claim.sub', '', false), set_config('request.jwt.claims', '', false);

-- Retention -----------------------------------------------------------------------------------------
UPDATE public.feedback_answers SET created_at = now() - INTERVAL '25 months' WHERE id = public.test_answer('COURSE', 2001, 4, 1);
UPDATE public.feedback_answers SET created_at = now() - INTERVAL '23 months' WHERE id = public.test_answer('COURSE', 2001, 4, 2);
INSERT INTO public.feedback_rounds (offer_kind, camp_id, parent_id, round_number, opens_at, closes_at)
    VALUES ('CAMP', public.test_uuid(7005), public.test_uuid(4), 1, now() - INTERVAL '26 months', now() - INTERVAL '25 months');
SELECT public.test_assert(private.purge_expired_feedback() = 2, 'purge: one answer older than 24 months and one round closed 24 months ago are deleted');
SELECT public.test_assert(public.test_answer('COURSE', 2001, 4, 1) IS NULL AND public.test_round('COURSE', 2001, 4, 1) IS NOT NULL
    AND public.test_answer('COURSE', 2001, 4, 2) IS NOT NULL AND public.test_round('CAMP', 7005, 4) IS NULL
    AND public.test_round('CAMP', 7002, 7) IS NOT NULL, 'purge: newer answers and rounds stay');
SELECT public.test_assert(private.purge_expired_feedback() = 0, 'purge: second run deletes nothing');
SELECT private.run_daily_feedback_jobs();
SELECT public.test_assert((SELECT count(*) FROM public.feedback_rounds) = 8, 'the scheduled entry point runs both jobs without creating extra rounds');

-- Account deletion ----------------------------------------------------------------------------------
UPDATE public.profiles SET deleted_at = now() WHERE id = public.test_uuid(8);
SELECT public.test_assert(NOT EXISTS (SELECT 1 FROM public.feedback_rounds WHERE parent_id = public.test_uuid(8))
    AND NOT EXISTS (SELECT 1 FROM public.feedback_answers WHERE parent_id = public.test_uuid(8)), 'soft account deletion erases the parent''s feedback');
DELETE FROM auth.users WHERE id = public.test_uuid(7);
SELECT public.test_assert(NOT EXISTS (SELECT 1 FROM public.feedback_rounds WHERE parent_id = public.test_uuid(7))
    AND NOT EXISTS (SELECT 1 FROM public.feedback_answers WHERE parent_id = public.test_uuid(7)), 'hard account deletion cascades to the feedback');
SELECT public.test_assert(EXISTS (SELECT 1 FROM public.feedback_answers WHERE parent_id = public.test_uuid(4)), 'other parents keep their feedback');

SELECT set_config('request.jwt.claim.sub', '', false), set_config('request.jwt.claims', '', false);
\o
SELECT count(*) AS passed_assertions FROM public.test_results;

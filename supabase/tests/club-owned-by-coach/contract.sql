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
CREATE FUNCTION public.test_error(p_sql TEXT) RETURNS TEXT LANGUAGE plpgsql AS $$
BEGIN
    EXECUTE p_sql;
    RETURN 'OK';
EXCEPTION WHEN OTHERS THEN
    RETURN SQLERRM || '/' || SQLSTATE;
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
CREATE FUNCTION public.test_attendance(p_actor INTEGER, p_occurrence INTEGER, p_child INTEGER, p_qr BOOLEAN DEFAULT false)
RETURNS TEXT LANGUAGE sql AS $$
    SELECT coalesce(r->>'code', r->>'outcome') FROM (
        SELECT public.record_attendance_transaction(public.test_uuid(p_actor),
            jsonb_build_object('requestId', gen_random_uuid(), 'occurrenceId', public.test_uuid(p_occurrence),
                'status', 'PRESENT')
            || CASE WHEN p_qr THEN jsonb_build_object('qrToken', (SELECT qr_token FROM public.children WHERE id = public.test_uuid(p_child)))
                ELSE jsonb_build_object('childId', public.test_uuid(p_child)) END) AS r
    ) q
$$;
CREATE FUNCTION public.test_location(p_actor INTEGER, p_payload JSONB) RETURNS TEXT LANGUAGE sql AS $$
    SELECT CASE WHEN (r->>'success')::BOOLEAN THEN 'OK' ELSE r->>'code' END
    FROM (SELECT public.coach_live_location_transaction(public.test_uuid(p_actor), p_payload) AS r) q
$$;
CREATE FUNCTION public.test_create_club(p_user INTEGER, p_name TEXT DEFAULT 'Club Nou', p_cui TEXT DEFAULT 'RO123456',
    p_sports UUID[] DEFAULT '{}') RETURNS TEXT LANGUAGE plpgsql AS $$
BEGIN
    PERFORM public.create_own_club(public.test_uuid(p_user), p_name, 'Timisoara', '0712345678', 'club@local.test',
        p_cui, 'SC Club Nou SRL', 'Str. Test 1', 'J35/1/2026', NULL, p_sports);
    RETURN 'OK';
EXCEPTION WHEN OTHERS THEN
    RETURN SQLERRM || '/' || SQLSTATE;
END;
$$;
GRANT EXECUTE ON FUNCTION public.test_uuid(INTEGER), public.test_assert(BOOLEAN, TEXT), public.test_try(TEXT),
    public.test_error(TEXT), public.test_count(TEXT), public.test_act_as(INTEGER),
    public.test_attendance(INTEGER, INTEGER, INTEGER, BOOLEAN), public.test_location(INTEGER, JSONB),
    public.test_create_club(INTEGER, TEXT, TEXT, UUID[]) TO anon, authenticated, service_role;

SET session_replication_role = replica;
INSERT INTO auth.users (id, email)
    SELECT public.test_uuid(v), 'user-' || v || '@local.test' FROM generate_series(1, 13) v;
INSERT INTO public.profiles (id, email, name, role, enabled, deleted_at) VALUES
    (public.test_uuid(1), 'user-1@local.test', 'Club A', 'CLUB', true, NULL),
    (public.test_uuid(2), 'user-2@local.test', 'Antrenor proprietar B', 'COACH', true, NULL),
    (public.test_uuid(3), 'user-3@local.test', 'Antrenor membru B', 'COACH', true, NULL),
    (public.test_uuid(4), 'user-4@local.test', 'Parinte', 'PARENT', true, NULL),
    (public.test_uuid(5), 'user-5@local.test', 'Admin', 'ADMIN', true, NULL),
    (public.test_uuid(6), 'user-6@local.test', 'Antrenor fara club', 'COACH', true, NULL),
    (public.test_uuid(7), 'user-7@local.test', 'Antrenor fara fisa', 'COACH', true, NULL),
    (public.test_uuid(8), 'user-8@local.test', 'Antrenor dezactivat', 'COACH', false, NULL),
    (public.test_uuid(9), 'user-9@local.test', 'Club fara club', 'CLUB', true, NULL),
    (public.test_uuid(10), 'user-10@local.test', 'Antrenor membru A', 'COACH', true, NULL),
    (public.test_uuid(12), 'user-12@local.test', 'Antrenor sters', 'COACH', true, now()),
    (public.test_uuid(13), 'user-13@local.test', 'Antrenor club in asteptare', 'COACH', true, NULL);
INSERT INTO public.coach_profiles (id, user_id) VALUES
    (public.test_uuid(102), public.test_uuid(2)), (public.test_uuid(103), public.test_uuid(3)),
    (public.test_uuid(106), public.test_uuid(6)), (public.test_uuid(108), public.test_uuid(8)),
    (public.test_uuid(110), public.test_uuid(10)), (public.test_uuid(112), public.test_uuid(12)),
    (public.test_uuid(113), public.test_uuid(13));
INSERT INTO public.sports (id, code, name) VALUES
    (public.test_uuid(900), 'SWIM', 'Inot'), (public.test_uuid(901), 'RUN', 'Alergare');
INSERT INTO public.locations (id, name, type) VALUES (public.test_uuid(950), 'Bazin', 'POOL');
INSERT INTO public.clubs (id, owner_user_id, name, approved_at) VALUES
    (public.test_uuid(1001), public.test_uuid(1), 'Club A', now()),
    (public.test_uuid(1002), public.test_uuid(2), 'Club B', now()),
    (public.test_uuid(1003), public.test_uuid(13), 'Club P', NULL);
INSERT INTO public.club_coaches (club_id, coach_profile_id) VALUES
    (public.test_uuid(1001), public.test_uuid(110)),
    (public.test_uuid(1002), public.test_uuid(102)),
    (public.test_uuid(1002), public.test_uuid(103)),
    (public.test_uuid(1003), public.test_uuid(113)),
    (public.test_uuid(1003), public.test_uuid(103));
INSERT INTO public.courses (id, name, sport_id, coach_id, location_id, club_id, active) VALUES
    (public.test_uuid(2001), 'Curs A', public.test_uuid(900), public.test_uuid(10), public.test_uuid(950), public.test_uuid(1001), true),
    (public.test_uuid(2002), 'Curs B membru', public.test_uuid(900), public.test_uuid(3), public.test_uuid(950), public.test_uuid(1002), true),
    (public.test_uuid(2003), 'Curs B proprietar', public.test_uuid(900), public.test_uuid(2), public.test_uuid(950), public.test_uuid(1002), true),
    (public.test_uuid(2004), 'Curs personal', public.test_uuid(900), public.test_uuid(2), public.test_uuid(950), NULL, true);
INSERT INTO public.course_occurrences (id, course_id, starts_at, ends_at)
    SELECT public.test_uuid(1000 + v), public.test_uuid(v), now() - INTERVAL '10 minutes', now() + INTERVAL '50 minutes'
    FROM generate_series(2001, 2004) v;
INSERT INTO public.children (id, parent_id, name, birth_date, qr_token)
    SELECT public.test_uuid(v), public.test_uuid(4), 'Copil ' || v, DATE '2016-01-01', md5('qr-' || v)
    FROM generate_series(4001, 4004) v;
INSERT INTO public.enrollments (id, kind, entity_id, child_id, status, purchased_sessions, remaining_sessions, sessions_used)
    SELECT public.test_uuid(1000 + v), 'COURSE', public.test_uuid(v - 2000), public.test_uuid(v), 'ACTIVE', 10, 10, 0
    FROM generate_series(4001, 4004) v;
INSERT INTO public.payments (id, enrollment_id, method, status, amount, currency)
    SELECT public.test_uuid(1500 + v), public.test_uuid(1000 + v), 'CASH', 'PENDING', 10000, 'RON'
    FROM generate_series(4001, 4004) v;
INSERT INTO public.activities (id, name, sport_id, coach_id, location_id, club_id, activity_date, start_time, end_time) VALUES
    (public.test_uuid(6001), 'Activitate A', public.test_uuid(900), public.test_uuid(10), public.test_uuid(950), public.test_uuid(1001), current_date, '10:00', '11:00'),
    (public.test_uuid(6002), 'Activitate B membru', public.test_uuid(900), public.test_uuid(3), public.test_uuid(950), public.test_uuid(1002), current_date, '10:00', '11:00'),
    (public.test_uuid(6003), 'Activitate personala', public.test_uuid(900), public.test_uuid(2), public.test_uuid(950), NULL, current_date, '10:00', '11:00'),
    (public.test_uuid(6004), 'Activitate B proprietar', public.test_uuid(900), public.test_uuid(2), public.test_uuid(950), public.test_uuid(1002), current_date, '10:00', '11:00'),
    (public.test_uuid(6005), 'Activitate club in asteptare', public.test_uuid(900), public.test_uuid(3), public.test_uuid(950), public.test_uuid(1003), current_date, '10:00', '11:00');
INSERT INTO public.enrollments (id, kind, entity_id, child_id, status)
    SELECT public.test_uuid(600 + v), 'ACTIVITY', public.test_uuid(6000 + v), public.test_uuid(4001), 'ACTIVE'
    FROM generate_series(1, 5) v;
INSERT INTO public.camps (id, title, slug, period_start, period_end, club_id) VALUES
    (public.test_uuid(7001), 'Tabara B', 'tabara-b', current_date - 1, current_date + 1, public.test_uuid(1002)),
    (public.test_uuid(7002), 'Tabara A', 'tabara-a', current_date - 1, current_date + 1, public.test_uuid(1001));
INSERT INTO public.camp_coaches (camp_id, coach_profile_id, status) VALUES
    (public.test_uuid(7001), public.test_uuid(103), 'accepted'),
    (public.test_uuid(7002), public.test_uuid(110), 'accepted');
INSERT INTO public.coach_live_location_sessions (id, occurrence_id, camp_id, coach_id, consented_at, started_at, expires_at) VALUES
    (public.test_uuid(8001), public.test_uuid(3001), NULL, public.test_uuid(10), now(), now() - INTERVAL '5 minutes', now() + INTERVAL '1 hour'),
    (public.test_uuid(8002), public.test_uuid(3002), NULL, public.test_uuid(3), now(), now() - INTERVAL '5 minutes', now() + INTERVAL '1 hour'),
    (public.test_uuid(8003), public.test_uuid(3003), NULL, public.test_uuid(2), now(), now() - INTERVAL '5 minutes', now() + INTERVAL '1 hour'),
    (public.test_uuid(8004), NULL, public.test_uuid(7001), public.test_uuid(3), now(), now() - INTERVAL '5 minutes', now() + INTERVAL '1 hour'),
    (public.test_uuid(8005), NULL, public.test_uuid(7002), public.test_uuid(10), now(), now() - INTERVAL '5 minutes', now() + INTERVAL '1 hour');
SET session_replication_role = origin;

-- Attendance: CLUB owner (a), COACH owner (b), COACH member (c), coach rights (d).
SET ROLE service_role;
SELECT public.test_assert(public.test_attendance(1, 3001, 4001) = 'recorded', 'a: CLUB owner records manual attendance on his club course');
SELECT public.test_assert(public.test_attendance(1, 3001, 4001, true) = 'FORBIDDEN', 'a: CLUB owner cannot scan QR');
SELECT public.test_assert(public.test_attendance(1, 3002, 4002) = 'FORBIDDEN', 'a: CLUB owner has no rights on club B');
SELECT public.test_assert((public.record_attendance_transaction(public.test_uuid(1), jsonb_build_object('requestId', gen_random_uuid(),
    'occurrenceId', gen_random_uuid(), 'status', 'PRESENT', 'childId', public.test_uuid(4001)))->>'code') = 'FORBIDDEN',
    'a: CLUB owner gets FORBIDDEN for an unknown occurrence');
SELECT public.test_assert((public.record_attendance_transaction(public.test_uuid(2), jsonb_build_object('requestId', gen_random_uuid(),
    'occurrenceId', gen_random_uuid(), 'status', 'PRESENT', 'childId', public.test_uuid(4001)))->>'code') = 'OCCURRENCE_NOT_FOUND',
    'd: COACH keeps OCCURRENCE_NOT_FOUND for an unknown occurrence');
SELECT public.test_assert(public.test_attendance(3, 3003, 4003) = 'FORBIDDEN', 'c: member coach cannot record on the owner course');
SELECT public.test_assert(public.test_attendance(3, 3002, 4002, true) = 'recorded', 'c: member coach keeps QR on his own club course');
SELECT public.test_assert(public.test_attendance(10, 3001, 4001, true) = 'duplicate', 'c: member coach of A keeps QR on his course');
SELECT public.test_assert(public.test_attendance(2, 3001, 4001) = 'FORBIDDEN', 'b: COACH owner of B has no rights on club A');
SELECT public.test_assert(public.test_attendance(2, 3004, 4004, true) = 'recorded', 'd: COACH owner keeps QR on his personal course');
SELECT public.test_assert(public.test_attendance(2, 3003, 4003, true) = 'recorded', 'd: COACH owner keeps QR on his own course in his club');
\if :{?baseline}
SELECT public.test_assert(public.test_attendance(2, 3002, 4002) = 'FORBIDDEN', 'baseline: COACH owner had no club rights');
\else
SELECT public.test_assert(public.test_attendance(2, 3002, 4002) = 'recorded', 'b: COACH owner records manual attendance on a member course of B');
SELECT public.test_assert(public.test_attendance(2, 3002, 4002, true) = 'FORBIDDEN', 'b: COACH owner cannot scan QR on another coach course');
\endif
RESET ROLE;

-- Activity attendance roster.
SET ROLE authenticated;
SELECT public.test_act_as(1);
SELECT public.test_assert(public.test_count('SELECT * FROM public.activity_attendance_roster(public.test_uuid(6001))') = 1, 'a: CLUB owner reads his activity roster');
SELECT public.test_assert(public.test_try('SELECT public.activity_attendance_roster(public.test_uuid(6002))') = '42501', 'a: CLUB owner cannot read club B roster');
SELECT public.test_act_as(3);
SELECT public.test_assert(public.test_count('SELECT * FROM public.activity_attendance_roster(public.test_uuid(6002))') = 1, 'c: member coach reads his own activity roster');
SELECT public.test_assert(public.test_try('SELECT public.activity_attendance_roster(public.test_uuid(6004))') = '42501', 'c: member coach cannot read the owner activity roster');
SELECT public.test_assert(public.test_count('SELECT * FROM public.activity_attendance_roster(public.test_uuid(6005))') = 1, 'c: activity coach reads his roster in a pending club');
SELECT public.test_act_as(2);
SELECT public.test_assert(public.test_count('SELECT * FROM public.activity_attendance_roster(public.test_uuid(6003))') = 1, 'd: COACH owner reads his personal activity roster');
SELECT public.test_assert(public.test_count('SELECT * FROM public.activity_attendance_roster(public.test_uuid(6004))') = 1, 'd: COACH owner reads his own club activity roster');
SELECT public.test_assert(public.test_try('SELECT public.activity_attendance_roster(public.test_uuid(6001))') = '42501', 'b: COACH owner cannot read club A roster');
SELECT public.test_assert(public.test_count('SELECT * FROM public.activity_attendance_roster(public.test_uuid(6002))') = 1, 'b: COACH owner reads a member activity roster of B');
\if :{?baseline}
\else
SELECT public.test_act_as(13);
SELECT public.test_assert(public.test_try('SELECT public.activity_attendance_roster(public.test_uuid(6005))') = '42501', 'b: owner of a pending club cannot read the roster');
\endif

-- Cash payments list.
SELECT public.test_act_as(1);
SELECT public.test_assert(array(SELECT payment_id FROM public.get_cash_payments() ORDER BY 1) = ARRAY[public.test_uuid(5501)], 'a: CLUB owner sees the cash payments of club A');
SELECT public.test_act_as(10);
SELECT public.test_assert(array(SELECT payment_id FROM public.get_cash_payments() ORDER BY 1) = ARRAY[public.test_uuid(5501)], 'c: member coach of A sees his own offer payments');
SELECT public.test_act_as(3);
SELECT public.test_assert(array(SELECT payment_id FROM public.get_cash_payments() ORDER BY 1) = ARRAY[public.test_uuid(5502)], 'c: member coach of B sees only his own offer payments');
SELECT public.test_act_as(2);
\if :{?baseline}
SELECT public.test_assert(array(SELECT payment_id FROM public.get_cash_payments() ORDER BY 1) = ARRAY[public.test_uuid(5503), public.test_uuid(5504)], 'baseline: COACH owner saw only his offers');
\else
SELECT public.test_assert(array(SELECT payment_id FROM public.get_cash_payments() ORDER BY 1) = ARRAY[public.test_uuid(5502), public.test_uuid(5503), public.test_uuid(5504)], 'b+d: COACH owner sees club B and his own offer payments, not club A');
\endif

-- Club camps and competitions.
SELECT public.test_act_as(1);
SELECT public.test_assert(public.test_try($$INSERT INTO public.camps (title, slug, period_start, period_end, club_id) VALUES ('A1', 'a1', current_date, current_date, public.test_uuid(1001))$$) = 'OK', 'a: CLUB owner inserts a club A camp');
SELECT public.test_assert(public.test_try($$INSERT INTO public.camps (title, slug, period_start, period_end, club_id) VALUES ('A2', 'a2', current_date, current_date, public.test_uuid(1002))$$) = '42501', 'a: CLUB owner cannot insert a club B camp');
SELECT public.test_assert(public.test_try($$INSERT INTO public.competitions (start_at, end_at, registration_deadline_at, location_text, title, slug, description, club_id) VALUES (now() + INTERVAL '2 days', now() + INTERVAL '3 days', now() + INTERVAL '1 day', 'Timisoara', 'A1', 'ca1', 'x', public.test_uuid(1001))$$) = 'OK', 'a: CLUB owner inserts a club A competition');
SELECT public.test_assert(public.test_try($$INSERT INTO public.competitions (start_at, end_at, registration_deadline_at, location_text, title, slug, description, club_id) VALUES (now() + INTERVAL '2 days', now() + INTERVAL '3 days', now() + INTERVAL '1 day', 'Timisoara', 'A2', 'ca2', 'x', public.test_uuid(1002))$$) = '42501', 'a: CLUB owner cannot insert a club B competition');
SELECT public.test_act_as(3);
SELECT public.test_assert(public.test_try($$INSERT INTO public.camps (title, slug, period_start, period_end, club_id) VALUES ('M1', 'm1', current_date, current_date, public.test_uuid(1002))$$) = '42501', 'c: member coach cannot insert a club B camp');
SELECT public.test_assert(public.test_try($$INSERT INTO public.competitions (start_at, end_at, registration_deadline_at, location_text, title, slug, description, club_id) VALUES (now() + INTERVAL '2 days', now() + INTERVAL '3 days', now() + INTERVAL '1 day', 'Timisoara', 'M1', 'cm1', 'x', public.test_uuid(1002))$$) = '42501', 'c: member coach cannot insert a club B competition');
SELECT public.test_assert(public.test_try($$INSERT INTO public.camps (title, slug, period_start, period_end, coach_id) VALUES ('M2', 'm2', current_date, current_date, public.test_uuid(3))$$) = 'OK', 'c: member coach keeps his personal camps');
SELECT public.test_act_as(2);
SELECT public.test_assert(public.test_try($$INSERT INTO public.camps (title, slug, period_start, period_end, club_id) VALUES ('B0', 'b0', current_date, current_date, public.test_uuid(1001))$$) = '42501', 'b: COACH owner cannot insert a club A camp');
SELECT public.test_assert(public.test_try($$INSERT INTO public.competitions (start_at, end_at, registration_deadline_at, location_text, title, slug, description, club_id) VALUES (now() + INTERVAL '2 days', now() + INTERVAL '3 days', now() + INTERVAL '1 day', 'Timisoara', 'B0', 'cb0', 'x', public.test_uuid(1001))$$) = '42501', 'b: COACH owner cannot insert a club A competition');
SELECT public.test_assert(public.test_try($$INSERT INTO public.camps (title, slug, period_start, period_end, coach_id) VALUES ('B2', 'b2', current_date, current_date, public.test_uuid(2))$$) = 'OK', 'd: COACH owner keeps his personal camps');
SELECT public.test_assert(public.test_try($$INSERT INTO public.competitions (start_at, end_at, registration_deadline_at, location_text, title, slug, description, coach_id) VALUES (now() + INTERVAL '2 days', now() + INTERVAL '3 days', now() + INTERVAL '1 day', 'Timisoara', 'B2', 'cb2', 'x', public.test_uuid(2))$$) = 'OK', 'd: COACH owner keeps his personal competitions');
SELECT public.test_assert(public.test_try($$INSERT INTO public.camps (title, slug, period_start, period_end, club_id, coach_id) VALUES ('B3', 'b3', current_date, current_date, public.test_uuid(1002), public.test_uuid(2))$$) <> 'OK', 'b: a camp cannot belong to both the club and the coach');
\if :{?baseline}
SELECT public.test_assert(public.test_try($$INSERT INTO public.camps (title, slug, period_start, period_end, club_id) VALUES ('B1', 'b1', current_date, current_date, public.test_uuid(1002))$$) = '42501', 'baseline: COACH owner could not insert a club camp');
\else
SELECT public.test_assert(public.test_try($$INSERT INTO public.camps (title, slug, period_start, period_end, club_id) VALUES ('B1', 'b1', current_date, current_date, public.test_uuid(1002))$$) = 'OK', 'b: COACH owner inserts a club B camp');
SELECT public.test_assert(public.test_try($$INSERT INTO public.competitions (start_at, end_at, registration_deadline_at, location_text, title, slug, description, club_id) VALUES (now() + INTERVAL '2 days', now() + INTERVAL '3 days', now() + INTERVAL '1 day', 'Timisoara', 'B1', 'cb1', 'x', public.test_uuid(1002))$$) = 'OK', 'b: COACH owner inserts a club B competition');
\endif

-- Camp templates.
\set prices '''[{"age_from":6,"age_to":9,"components":[{"name":"Cazare","amount":40000}]}]''::jsonb'
SELECT public.test_act_as(1);
SELECT public.test_assert(public.test_try(format('SELECT public.save_camp_template(%L, %L, NULL, NULL, NULL, NULL, NULL, 10, false, %L, NULL, %s)', 'Sablon A', public.test_uuid(1001), 'RON', :'prices')) = 'OK', 'a: CLUB owner saves a club A template');
SELECT public.test_assert(public.test_try(format('SELECT public.save_camp_template(%L, %L, NULL, NULL, NULL, NULL, NULL, 10, false, %L, NULL, %s)', 'Sablon X', public.test_uuid(1002), 'RON', :'prices')) = '42501', 'a: CLUB owner cannot save a club B template');
SELECT public.test_assert(public.test_try(format('SELECT public.save_camp_template(%L, NULL, %L, NULL, NULL, NULL, NULL, 10, false, %L, NULL, %s)', 'Sablon Y', public.test_uuid(1), 'RON', :'prices')) = '42501', 'a: CLUB owner cannot save a personal template');
SELECT public.test_assert(public.test_try(format('SELECT public.save_camp_template(%L, NULL, NULL, NULL, NULL, NULL, NULL, 10, false, %L, NULL, %s)', 'Sablon Z', 'RON', :'prices')) = '42501', 'a: CLUB owner cannot save a template without a club');
SELECT public.test_assert(public.test_try($$INSERT INTO public.camp_templates (club_id, name, currency, age_prices) VALUES (public.test_uuid(1001), 'Direct A', 'RON', '[{"age_from":6,"age_to":9,"components":[{"name":"Cazare","amount":40000}]}]')$$) = 'OK', 'a: CLUB owner inserts a club template directly');
SELECT public.test_assert(public.test_count('SELECT * FROM public.camp_templates') = 2, 'a: CLUB owner sees his two club templates');
SELECT public.test_act_as(3);
SELECT public.test_assert(public.test_try(format('SELECT public.save_camp_template(%L, %L, NULL, NULL, NULL, NULL, NULL, 10, false, %L, NULL, %s)', 'Sablon M', public.test_uuid(1002), 'RON', :'prices')) = '42501', 'c: member coach cannot save a club B template');
SELECT public.test_assert(public.test_try($$INSERT INTO public.camp_templates (club_id, name, currency, age_prices) VALUES (public.test_uuid(1002), 'Direct M', 'RON', '[{"age_from":6,"age_to":9,"components":[{"name":"Cazare","amount":40000}]}]')$$) = '42501', 'c: member coach cannot insert a club B template');
SELECT public.test_assert(public.test_try(format('SELECT public.save_camp_template(%L, NULL, %L, NULL, NULL, NULL, NULL, 10, false, %L, NULL, %s)', 'Sablon personal M', public.test_uuid(3), 'RON', :'prices')) = 'OK', 'c: member coach saves a personal template');
SELECT public.test_act_as(2);
SELECT public.test_assert(public.test_try(format('SELECT public.save_camp_template(%L, NULL, %L, NULL, NULL, NULL, NULL, 10, false, %L, NULL, %s)', 'Sablon personal B', public.test_uuid(2), 'RON', :'prices')) = 'OK', 'd: COACH owner saves a personal template');
SELECT public.test_assert(public.test_try(format('SELECT public.save_camp_template(%L, %L, NULL, NULL, NULL, NULL, NULL, 10, false, %L, NULL, %s)', 'Sablon X', public.test_uuid(1001), 'RON', :'prices')) = '42501', 'b: COACH owner cannot save a club A template');
SELECT public.test_assert(public.test_try(format('SELECT public.save_camp_template(%L, %L, %L, NULL, NULL, NULL, NULL, 10, false, %L, NULL, %s)', 'Sablon X', public.test_uuid(1002), public.test_uuid(2), 'RON', :'prices')) = '42501', 'b: COACH owner cannot save a template for club and coach at once');
\if :{?baseline}
SELECT public.test_assert(public.test_try(format('SELECT public.save_camp_template(%L, %L, NULL, NULL, NULL, NULL, NULL, 10, false, %L, NULL, %s)', 'Sablon B', public.test_uuid(1002), 'RON', :'prices')) = '42501', 'baseline: COACH owner could not save a club template');
\else
SELECT public.test_assert(public.test_try(format('SELECT public.save_camp_template(%L, %L, NULL, NULL, NULL, NULL, NULL, 10, false, %L, NULL, %s)', 'Sablon B', public.test_uuid(1002), 'RON', :'prices')) = 'OK', 'b: COACH owner saves a club B template');
SELECT public.test_assert(public.test_count('SELECT * FROM public.camp_templates') = 2, 'b+d: COACH owner sees his personal and his club template');
SELECT public.test_assert(public.test_count($$UPDATE public.camp_templates SET capacity = 20 WHERE club_id = public.test_uuid(1002) RETURNING id$$) = 1, 'b: COACH owner updates his club template');
SELECT public.test_act_as(3);
SELECT public.test_assert(public.test_count('SELECT * FROM public.camp_templates') = 1, 'c: member coach sees only his personal template');
SELECT public.test_assert(public.test_count($$UPDATE public.camp_templates SET capacity = 30 WHERE club_id = public.test_uuid(1002) RETURNING id$$) = 0, 'c: member coach cannot update the club template');
SELECT public.test_assert(public.test_count($$DELETE FROM public.camp_templates WHERE club_id = public.test_uuid(1002) RETURNING id$$) = 0, 'c: member coach cannot delete the club template');
SELECT public.test_act_as(1);
SELECT public.test_assert(public.test_count($$DELETE FROM public.camp_templates WHERE club_id = public.test_uuid(1002) RETURNING id$$) = 0, 'a: CLUB owner cannot delete the club B template');
SELECT public.test_act_as(2);
SELECT public.test_assert(public.test_count($$DELETE FROM public.camp_templates WHERE club_id = public.test_uuid(1002) RETURNING id$$) = 1, 'b: COACH owner deletes his club template');
\endif

-- Club announcements were already ownership based (00021, 00097).
SELECT public.test_act_as(3);
SELECT public.test_assert(public.test_try($$INSERT INTO public.club_announcements (club_id, author_user_id, title, content, audience_kind) VALUES (public.test_uuid(1002), public.test_uuid(3), 'T', 'C', 'CLUB')$$) = '42501', 'c: member coach cannot post a club B announcement');
SELECT public.test_act_as(1);
SELECT public.test_assert(public.test_try($$INSERT INTO public.club_announcements (club_id, author_user_id, title, content, audience_kind) VALUES (public.test_uuid(1001), public.test_uuid(1), 'A', 'C', 'CLUB')$$) = 'OK', 'a: CLUB owner posts a club A announcement');
SELECT public.test_assert(public.test_try($$INSERT INTO public.club_announcements (club_id, author_user_id, title, content, audience_kind) VALUES (public.test_uuid(1002), public.test_uuid(1), 'A', 'C', 'CLUB')$$) = '42501', 'a: CLUB owner cannot post a club B announcement');
SELECT public.test_act_as(2);
SELECT public.test_assert(public.test_try($$INSERT INTO public.club_announcements (club_id, author_user_id, title, content, audience_kind) VALUES (public.test_uuid(1002), public.test_uuid(2), 'B', 'C', 'CLUB')$$) = 'OK', 'b: COACH owner posts a club B announcement');
SELECT public.test_assert(public.test_try($$INSERT INTO public.club_announcements (club_id, author_user_id, title, content, audience_kind) VALUES (public.test_uuid(1001), public.test_uuid(2), 'B', 'C', 'CLUB')$$) = '42501', 'b: COACH owner cannot post a club A announcement');
SELECT public.test_assert(public.test_count('SELECT * FROM public.club_announcements') = 1, 'b: COACH owner reads only his club announcements');
SELECT public.test_assert(public.test_count($$UPDATE public.club_announcements SET title = 'B2' WHERE club_id = public.test_uuid(1002) RETURNING id$$) = 1, 'b: COACH owner updates his club announcement');
SELECT public.test_act_as(3);
SELECT public.test_assert(public.test_count('SELECT * FROM public.club_announcements') = 0, 'c: member coach does not read the club-wide announcement');
SELECT public.test_assert(public.test_count($$UPDATE public.club_announcements SET title = 'M' RETURNING id$$) = 0, 'c: member coach cannot update club announcements');
RESET ROLE;

-- Live location (service-only paths with p_actor).
SELECT public.test_assert(private.location_session_audience(public.test_uuid(1), public.test_uuid(8001))
    AND private.location_session_audience(public.test_uuid(1), public.test_uuid(8005))
    AND NOT private.location_session_audience(public.test_uuid(1), public.test_uuid(8002))
    AND NOT private.location_session_audience(public.test_uuid(1), public.test_uuid(8004)), 'a: CLUB owner sees only club A sessions');
SELECT public.test_assert(private.location_session_audience(public.test_uuid(3), public.test_uuid(8002))
    AND private.location_session_audience(public.test_uuid(3), public.test_uuid(8004))
    AND NOT private.location_session_audience(public.test_uuid(3), public.test_uuid(8003))
    AND NOT private.location_session_audience(public.test_uuid(3), public.test_uuid(8001)), 'c: member coach sees only his own sessions');
SELECT public.test_assert(private.location_session_audience(public.test_uuid(2), public.test_uuid(8003))
    AND NOT private.location_session_audience(public.test_uuid(2), public.test_uuid(8001))
    AND NOT private.location_session_audience(public.test_uuid(2), public.test_uuid(8005)), 'b+d: COACH owner sees his own session and nothing in club A');
SELECT public.test_assert(private.is_camp_location_staff(public.test_uuid(1), public.test_uuid(7002))
    AND NOT private.is_camp_location_staff(public.test_uuid(1), public.test_uuid(7001))
    AND private.is_camp_location_staff(public.test_uuid(3), public.test_uuid(7001))
    AND NOT private.is_camp_location_staff(public.test_uuid(3), public.test_uuid(7002))
    AND private.is_camp_location_staff(public.test_uuid(10), public.test_uuid(7002))
    AND NOT private.is_camp_location_staff(public.test_uuid(2), public.test_uuid(7002))
    AND NOT private.is_camp_location_staff(public.test_uuid(4), public.test_uuid(7001)), 'camp staff: club owners, camp coaches and nobody else');
SELECT public.test_assert(jsonb_array_length(private.list_coach_live_locations(public.test_uuid(1))->'sessions') = 2, 'a: CLUB owner lists the club A sessions');
SELECT public.test_assert(jsonb_array_length(private.list_coach_live_locations(public.test_uuid(3))->'sessions') = 2, 'c: member coach lists only his own sessions');
SELECT public.test_assert(jsonb_array_length(private.list_coach_live_locations(public.test_uuid(10))->'sessions') = 2, 'c: member coach of A lists only his own sessions');
SET ROLE service_role;
SELECT public.test_assert(public.test_location(1, jsonb_build_object('action', 'read', 'occurrenceId', public.test_uuid(3001), 'sessionId', public.test_uuid(8001))) = 'OK', 'a: CLUB owner reads a club A position');
SELECT public.test_assert(public.test_location(1, jsonb_build_object('action', 'read', 'occurrenceId', public.test_uuid(3002), 'sessionId', public.test_uuid(8002))) = 'FORBIDDEN', 'a: CLUB owner cannot read a club B position');
SELECT public.test_assert(public.test_location(1, jsonb_build_object('action', 'read', 'campId', public.test_uuid(7002), 'coachId', public.test_uuid(10), 'sessionId', public.test_uuid(8005))) = 'OK', 'a: CLUB owner reads a club A camp position');
SELECT public.test_assert(public.test_location(3, jsonb_build_object('action', 'read', 'occurrenceId', public.test_uuid(3003), 'sessionId', public.test_uuid(8003))) = 'FORBIDDEN', 'c: member coach cannot read the owner position');
SELECT public.test_assert(public.test_location(3, jsonb_build_object('action', 'status', 'occurrenceId', public.test_uuid(3003))) = 'FORBIDDEN', 'c: member coach cannot read the owner session status');
SELECT public.test_assert(public.test_location(3, jsonb_build_object('action', 'read', 'occurrenceId', public.test_uuid(3002), 'sessionId', public.test_uuid(8002))) = 'OK', 'c: member coach reads his own position');
SELECT public.test_assert(public.test_location(10, jsonb_build_object('action', 'read', 'occurrenceId', public.test_uuid(3001), 'sessionId', public.test_uuid(8001))) = 'OK', 'c: member coach of A reads his own position');
SELECT public.test_assert(public.test_location(2, jsonb_build_object('action', 'read', 'occurrenceId', public.test_uuid(3003), 'sessionId', public.test_uuid(8003))) = 'OK', 'd: COACH owner reads his own position');
SELECT public.test_assert(public.test_location(2, jsonb_build_object('action', 'read', 'occurrenceId', public.test_uuid(3001), 'sessionId', public.test_uuid(8001))) = 'FORBIDDEN', 'b: COACH owner cannot read a club A position');
SELECT public.test_assert(public.test_location(2, jsonb_build_object('action', 'read', 'campId', public.test_uuid(7002), 'coachId', public.test_uuid(10), 'sessionId', public.test_uuid(8005))) = 'FORBIDDEN', 'b: COACH owner cannot read a club A camp position');
SELECT public.test_assert(public.test_location(2, jsonb_build_object('action', 'stop', 'occurrenceId', public.test_uuid(3002), 'sessionId', public.test_uuid(8002))) = 'FORBIDDEN', 'b: COACH owner cannot stop a member session');
SELECT public.test_assert(public.test_location(2, jsonb_build_object('action', 'start', 'occurrenceId', public.test_uuid(3002), 'requestId', gen_random_uuid(), 'consent', true)) = 'FORBIDDEN', 'b: COACH owner cannot start a member session');
\if :{?baseline}
SELECT public.test_assert(public.test_location(2, jsonb_build_object('action', 'read', 'occurrenceId', public.test_uuid(3002), 'sessionId', public.test_uuid(8002))) = 'FORBIDDEN', 'baseline: COACH owner could not read member positions');
\else
SELECT public.test_assert(public.test_location(2, jsonb_build_object('action', 'read', 'occurrenceId', public.test_uuid(3002), 'sessionId', public.test_uuid(8002))) = 'OK', 'b: COACH owner reads a member position in club B');
SELECT public.test_assert(public.test_location(2, jsonb_build_object('action', 'status', 'occurrenceId', public.test_uuid(3002))) = 'OK', 'b: COACH owner reads a member session status in club B');
SELECT public.test_assert(public.test_location(2, jsonb_build_object('action', 'read', 'campId', public.test_uuid(7001), 'coachId', public.test_uuid(3), 'sessionId', public.test_uuid(8004))) = 'OK', 'b: COACH owner reads a club B camp position');
SELECT public.test_assert(jsonb_array_length(public.coach_live_location_transaction(public.test_uuid(2), '{"action":"list"}')->'sessions') = 3, 'b+d: COACH owner lists his own and club B sessions');
\endif
RESET ROLE;
\if :{?baseline}
\else
SELECT public.test_assert(private.location_session_audience(public.test_uuid(2), public.test_uuid(8002))
    AND private.location_session_audience(public.test_uuid(2), public.test_uuid(8004)), 'b: COACH owner is in the audience of club B sessions');
SELECT public.test_assert(private.is_camp_location_staff(public.test_uuid(2), public.test_uuid(7001)), 'b: COACH owner is camp staff of club B camps');
SELECT public.test_assert(NOT private.is_camp_location_staff(public.test_uuid(13), public.test_uuid(7001)), 'c: another club owner is not camp staff');

-- Ownership helper.
SELECT public.test_act_as(2);
SELECT public.test_assert(private.caller_owns_club(public.test_uuid(1002)) AND NOT private.caller_owns_club(public.test_uuid(1001))
    AND NOT private.caller_owns_club(NULL), 'caller_owns_club: only the owned club');
SELECT public.test_act_as(3);
SELECT public.test_assert(NOT private.caller_owns_club(public.test_uuid(1002)), 'caller_owns_club: a member is not an owner');
SELECT public.test_act_as(13);
SELECT public.test_assert(private.caller_owns_club(public.test_uuid(1003)), 'caller_owns_club: an owner owns his pending club');
SELECT set_config('request.jwt.claim.sub', '', false), set_config('request.jwt.claims', '', false);
UPDATE public.profiles SET enabled = false WHERE id = public.test_uuid(13);
SELECT public.test_act_as(13);
SELECT public.test_assert(NOT private.caller_owns_club(public.test_uuid(1003)), 'caller_owns_club: a disabled owner owns nothing');
SELECT set_config('request.jwt.claim.sub', '', false), set_config('request.jwt.claims', '', false);
UPDATE public.profiles SET enabled = true WHERE id = public.test_uuid(13);
SELECT public.test_assert(NOT has_function_privilege('authenticated', 'private.caller_owns_club(uuid)', 'EXECUTE')
    AND NOT has_function_privilege('anon', 'private.caller_owns_club(uuid)', 'EXECUTE'), 'caller_owns_club is not callable by clients');

-- create_own_club.
SELECT public.test_assert(NOT has_function_privilege('authenticated', 'public.create_own_club(uuid,text,text,text,text,text,text,text,text,text,uuid[])', 'EXECUTE')
    AND NOT has_function_privilege('anon', 'public.create_own_club(uuid,text,text,text,text,text,text,text,text,text,uuid[])', 'EXECUTE')
    AND has_function_privilege('service_role', 'public.create_own_club(uuid,text,text,text,text,text,text,text,text,text,uuid[])', 'EXECUTE'),
    'create_own_club is executable only by service_role');
SET ROLE authenticated;
SELECT public.test_act_as(6);
SELECT public.test_assert(public.test_create_club(6) LIKE '%/42501', 'authenticated cannot call create_own_club');
SET ROLE anon;
SELECT public.test_assert(public.test_create_club(6) LIKE '%/42501', 'anon cannot call create_own_club');
RESET ROLE;
SELECT set_config('request.jwt.claim.sub', '', false), set_config('request.jwt.claims', '', false);
SET ROLE service_role;
SELECT public.test_assert(public.test_create_club(4) = 'ROLE_NOT_ELIGIBLE/42501', 'create_own_club rejects a PARENT');
SELECT public.test_assert(public.test_create_club(9) = 'ROLE_NOT_ELIGIBLE/42501', 'create_own_club rejects a CLUB account');
SELECT public.test_assert(public.test_create_club(5) = 'ROLE_NOT_ELIGIBLE/42501', 'create_own_club rejects an ADMIN');
SELECT public.test_assert(public.test_create_club(7) = 'ROLE_NOT_ELIGIBLE/42501', 'create_own_club rejects a COACH without a coach profile');
SELECT public.test_assert(public.test_create_club(8) = 'PROFILE_DISABLED/42501', 'create_own_club rejects a disabled COACH');
SELECT public.test_assert(public.test_create_club(12) = 'PROFILE_DISABLED/42501', 'create_own_club rejects a deleted COACH');
SELECT public.test_assert(public.test_create_club(99) = 'PROFILE_NOT_FOUND/42501', 'create_own_club rejects an unknown user');
SELECT public.test_assert(public.test_create_club(2) = 'CLUB_ALREADY_OWNED/23514', 'create_own_club rejects a COACH who owns a club');
SELECT public.test_assert(public.test_create_club(6, 'X') = 'INVALID_REQUEST/22023', 'create_own_club rejects a short name');
SELECT public.test_assert(public.test_create_club(6, repeat('x', 201)) = 'INVALID_REQUEST/22023', 'create_own_club rejects a long name');
SELECT public.test_assert(public.test_create_club(6, 'Club Nou', '  ') = 'INVALID_REQUEST/22023', 'create_own_club rejects an empty CUI');
SELECT public.test_assert(public.test_create_club(6, 'Club Nou', NULL) = 'INVALID_REQUEST/22023', 'create_own_club rejects a missing CUI');
SELECT public.test_assert(public.test_create_club(6, 'Club Nou', 'RO1', ARRAY[gen_random_uuid()]) = 'INVALID_REQUEST/22023', 'create_own_club rejects an unknown sport');
SELECT public.test_assert(public.test_create_club(6, 'Club Nou', 'RO1', ARRAY[NULL::UUID]) = 'INVALID_REQUEST/22023', 'create_own_club rejects a NULL sport');
SELECT public.test_assert(NOT EXISTS (SELECT FROM public.clubs WHERE owner_user_id = public.test_uuid(6)), 'rejected calls create no club');
CREATE TEMP TABLE test_created AS SELECT public.create_own_club(public.test_uuid(6), '  Triatlon Team  ', 'Timisoara', '0712345678',
    'club@local.test', ' RO123456 ', 'SC Triatlon SRL', 'Str. Test 1', 'J35/1/2026', '  SC Triatlon SRL ',
    ARRAY[public.test_uuid(900), public.test_uuid(900), public.test_uuid(901)]) AS result;
RESET ROLE;
SELECT public.test_assert((SELECT result->>'clubName' = 'Triatlon Team' AND (result->>'clubId')::UUID = c.id
        AND jsonb_typeof(result) = 'object' AND (SELECT count(*) FROM jsonb_object_keys(result)) = 2
    FROM test_created, public.clubs c WHERE c.owner_user_id = public.test_uuid(6)), 'create_own_club returns clubId and clubName');
SELECT public.test_assert((SELECT approved_at IS NULL AND approved_by IS NULL AND company_cui = 'RO123456' AND city = 'Timisoara'
        AND phone = '0712345678' AND email = 'club@local.test' AND company_name = 'SC Triatlon SRL'
        AND company_address = 'Str. Test 1' AND company_reg_number = 'J35/1/2026' AND stripe_account_id IS NULL
    FROM public.clubs WHERE owner_user_id = public.test_uuid(6)), 'the new club waits for approval with the given company data');
SELECT public.test_assert((SELECT array_agg(sport_id ORDER BY sport_id) FROM public.club_sports cs JOIN public.clubs c ON c.id = cs.club_id
    WHERE c.owner_user_id = public.test_uuid(6)) = ARRAY[public.test_uuid(900), public.test_uuid(901)], 'the new club has the distinct sports');
SELECT public.test_assert(EXISTS (SELECT FROM public.club_coaches cc JOIN public.clubs c ON c.id = cc.club_id
    WHERE c.owner_user_id = public.test_uuid(6) AND cc.coach_profile_id = public.test_uuid(106)), 'the owner is a coach of the new club');
SELECT public.test_assert((SELECT role = 'COACH' FROM public.profiles WHERE id = public.test_uuid(6)), 'the owner stays COACH');
SELECT public.test_assert(NOT EXISTS (SELECT FROM public.subscriptions s JOIN public.clubs c ON c.id = s.club_id
    WHERE c.owner_user_id = public.test_uuid(6)), 'creating the club starts no subscription trial');
SET ROLE service_role;
SELECT public.test_assert(public.test_create_club(6) = 'CLUB_ALREADY_OWNED/23514', 'a second create_own_club is rejected');
RESET ROLE;
SELECT public.test_assert((SELECT count(*) = 1 FROM public.clubs WHERE owner_user_id = public.test_uuid(6)), 'the coach still owns one club');
SELECT result->>'clubId' AS new_club_id FROM test_created \gset
SELECT public.test_act_as(6);
SET ROLE authenticated;
SELECT public.test_assert(public.test_error(format($$INSERT INTO public.camps (title, slug, period_start, period_end, club_id) VALUES ('N1', 'n1', current_date, current_date, %L)$$,
    :'new_club_id')) LIKE 'Clubul%/42501', 'the pending club cannot add offers yet');
SELECT public.test_assert(public.test_try(format('SELECT public.approve_club(%L)', :'new_club_id')) = '42501', 'the coach owner cannot approve his own club');
SELECT public.test_assert(public.test_try('SELECT * FROM public.admin_clubs()') = '42501', 'the coach owner cannot read the admin club list');
RESET ROLE;
SELECT public.test_act_as(5);
SET ROLE authenticated;
SELECT public.test_assert((SELECT approved_at IS NULL AND name = 'Triatlon Team' AND company_cui = 'RO123456'
    FROM public.admin_clubs() WHERE id = :'new_club_id'), 'admin_clubs lists the coach-owned club as pending with its company');
SELECT public.test_assert(public.test_try(format('SELECT public.approve_club(%L)', :'new_club_id')) = 'OK', 'an admin approves the coach-owned club');
SELECT public.test_assert((SELECT approved_at IS NOT NULL FROM public.admin_clubs() WHERE id = :'new_club_id'), 'admin_clubs shows the coach-owned club as approved');
RESET ROLE;
SELECT public.test_assert((SELECT approved_by = public.test_uuid(5) FROM public.clubs WHERE id = :'new_club_id'), 'the approval records the admin');
SELECT public.test_assert((SELECT role = 'COACH' FROM public.profiles WHERE id = public.test_uuid(6)), 'approval keeps the owner COACH');
SELECT public.test_act_as(6);
SET ROLE authenticated;
SELECT public.test_assert(public.test_try(format($$INSERT INTO public.camps (title, slug, period_start, period_end, club_id) VALUES ('N2', 'n2', current_date, current_date, %L)$$,
    :'new_club_id')) = 'OK', 'after approval the coach owner adds a club camp');
RESET ROLE;
SELECT set_config('request.jwt.claim.sub', '', false), set_config('request.jwt.claims', '', false);

-- Stored ANAF state (00171).
SELECT public.test_assert((SELECT anaf_verified_at IS NOT NULL AND anaf_verified_at <= now()
        AND anaf_checked_name = 'SC Triatlon SRL'
    FROM public.clubs WHERE id = :'new_club_id'), 'create_own_club stores the ANAF checked name and time');
SELECT public.test_assert((SELECT anaf_verified_at IS NULL AND anaf_checked_name IS NULL
    FROM public.clubs WHERE id = public.test_uuid(1002)), 'older clubs have no stored ANAF state');
SET ROLE service_role;
SELECT public.test_assert(public.test_error($$SELECT public.create_own_club(public.test_uuid(10), 'Club X', NULL, NULL, NULL, 'RO1',
    NULL, NULL, NULL, repeat('x', 301))$$) = 'INVALID_REQUEST/22023', 'create_own_club rejects a too long ANAF name');
RESET ROLE;
SELECT public.test_act_as(6);
SET ROLE authenticated;
SELECT public.test_assert(public.test_try(format($$UPDATE public.clubs SET anaf_checked_name = 'Alt nume' WHERE id = %L$$,
    :'new_club_id')) = '42501', 'the coach owner cannot change anaf_checked_name');
SELECT public.test_assert(public.test_try(format($$UPDATE public.clubs SET anaf_verified_at = NULL WHERE id = %L$$,
    :'new_club_id')) = '42501', 'the coach owner cannot clear anaf_verified_at');
SELECT public.test_assert(public.test_count(format($$UPDATE public.clubs SET description = 'Despre club' WHERE id = %L RETURNING id$$,
    :'new_club_id')) = 1, 'the coach owner still updates his club profile');
SELECT public.test_assert(public.test_try('SELECT anaf_checked_name FROM public.clubs') = '42501'
    AND public.test_try('SELECT anaf_verified_at FROM public.clubs') = '42501', 'authenticated cannot select the ANAF columns directly');
SELECT public.test_assert((SELECT anaf_checked_name = 'SC Triatlon SRL' AND anaf_verified_at IS NOT NULL FROM public.my_club()),
    'the owner reads the ANAF state through my_club');
RESET ROLE;
SELECT public.test_act_as(1);
SET ROLE authenticated;
SELECT public.test_assert(public.test_try($$UPDATE public.clubs SET anaf_verified_at = now(), anaf_checked_name = 'Club A SRL' WHERE id = public.test_uuid(1001)$$) = '42501',
    'a CLUB owner cannot mark his club as ANAF verified');
RESET ROLE;
SELECT public.test_act_as(5);
SET ROLE authenticated;
SELECT public.test_assert(public.test_count(format($$UPDATE public.clubs SET anaf_checked_name = 'SC Triatlon Corectat SRL', anaf_verified_at = now() WHERE id = %L RETURNING id$$,
    :'new_club_id')) = 1, 'an ADMIN corrects the ANAF state');
RESET ROLE;
SELECT public.test_assert((SELECT anaf_checked_name = 'SC Triatlon Corectat SRL' FROM public.clubs WHERE id = :'new_club_id'), 'the ADMIN correction is stored');
SELECT set_config('request.jwt.claim.sub', '', false), set_config('request.jwt.claims', '', false);
SET ROLE anon;
SELECT public.test_assert(public.test_try('SELECT anaf_verified_at FROM public.clubs') = '42501'
    AND public.test_try('SELECT anaf_checked_name FROM public.clubs') = '42501', 'anon cannot read the ANAF columns');
RESET ROLE;
SET ROLE service_role;
SELECT public.test_assert(public.test_count(format($$UPDATE public.clubs SET anaf_checked_name = 'SC Triatlon SRL' WHERE id = %L RETURNING id$$,
    :'new_club_id')) = 1, 'the service role writes the ANAF state');
RESET ROLE;

-- Monthly card total with an explicit acting subject (00171).
SET session_replication_role = replica;
UPDATE public.clubs SET stripe_account_id = 'acct_club_a' WHERE id = public.test_uuid(1001);
UPDATE public.clubs SET stripe_account_id = 'acct_club_b' WHERE id = public.test_uuid(1002);
UPDATE public.coach_profiles SET stripe_account_id = 'acct_coach_2' WHERE id = public.test_uuid(102);
INSERT INTO public.payments (id, enrollment_id, method, status, amount, currency, paid_at, stripe_destination_account) VALUES
    (public.test_uuid(9101), public.test_uuid(5001), 'CARD', 'SUCCEEDED', 30000, 'RON', now(), 'acct_club_a'),
    (public.test_uuid(9102), public.test_uuid(5002), 'CARD', 'SUCCEEDED', 20000, 'RON', now(), 'acct_club_b'),
    (public.test_uuid(9103), public.test_uuid(5004), 'CARD', 'SUCCEEDED', 10000, 'RON', now(), 'acct_coach_2');
SET session_replication_role = origin;
SELECT public.test_assert(NOT has_function_privilege('anon', 'public.get_card_payments_month(text)', 'EXECUTE')
    AND has_function_privilege('authenticated', 'public.get_card_payments_month(text)', 'EXECUTE')
    AND to_regprocedure('public.get_card_payments_month()') IS NULL, 'get_card_payments_month(p_as) replaces the old signature');
SET ROLE authenticated;
SELECT public.test_act_as(1);
SELECT public.test_assert((SELECT collected FROM public.get_card_payments_month()) = 30000, 'a: CLUB default reads the club account');
SELECT public.test_assert((SELECT collected FROM public.get_card_payments_month('club')) = 30000, 'a: CLUB as club reads the club account');
RESET ROLE;
UPDATE public.payments SET status = 'PARTIAL', amount_refunded = 5000 WHERE id = public.test_uuid(9101);
SET ROLE authenticated;
SELECT public.test_assert((SELECT collected FROM public.get_card_payments_month('club')) = 30000, 'a: a partially refunded card payment (00191 PARTIAL) still counts in the month');
RESET ROLE;
UPDATE public.payments SET status = 'SUCCEEDED', amount_refunded = 0 WHERE id = public.test_uuid(9101);
SET ROLE authenticated;
SELECT public.test_assert(public.test_try($$SELECT * FROM public.get_card_payments_month('coach')$$) = '42501', 'a: CLUB cannot read as coach');
SELECT public.test_act_as(2);
SELECT public.test_assert((SELECT collected FROM public.get_card_payments_month()) = 10000, 'd: COACH owner default reads his coach account');
SELECT public.test_assert((SELECT collected FROM public.get_card_payments_month('coach')) = 10000, 'd: COACH owner as coach reads his coach account');
SELECT public.test_assert((SELECT collected FROM public.get_card_payments_month('club')) = 20000, 'b: COACH owner as club reads the club B account');
SELECT public.test_assert(public.test_error($$SELECT * FROM public.get_card_payments_month('CLUB')$$) = 'INVALID_REQUEST/22023', 'an invalid acting subject is refused');
SELECT public.test_act_as(3);
SELECT public.test_assert((SELECT collected FROM public.get_card_payments_month()) = 0, 'c: member coach default reads only his own account');
SELECT public.test_assert(public.test_try($$SELECT * FROM public.get_card_payments_month('club')$$) = '42501', 'c: member coach cannot read as club');
SELECT public.test_act_as(13);
SELECT public.test_assert((SELECT collected FROM public.get_card_payments_month('club')) = 0, 'b: owner of a club without Stripe reads zero');
SELECT public.test_act_as(4);
SELECT public.test_assert(public.test_try($$SELECT * FROM public.get_card_payments_month('club')$$) = '42501', 'a parent cannot read card totals');
RESET ROLE;
SELECT set_config('request.jwt.claim.sub', '', false), set_config('request.jwt.claims', '', false);
\endif

-- clubs_insert: clients cannot create clubs for themselves any more.
SET ROLE authenticated;
\if :{?baseline}
SELECT public.test_act_as(4);
SELECT public.test_assert(public.test_try($$INSERT INTO public.clubs (owner_user_id, name) VALUES (public.test_uuid(4), 'Club parinte')$$) = 'OK', 'baseline: a PARENT could insert a club owned by himself');
\else
SELECT public.test_act_as(4);
SELECT public.test_assert(public.test_try($$INSERT INTO public.clubs (owner_user_id, name) VALUES (public.test_uuid(4), 'Club parinte')$$) = '42501', 'clubs_insert: a PARENT cannot insert a club');
SELECT public.test_act_as(3);
SELECT public.test_assert(public.test_try($$INSERT INTO public.clubs (owner_user_id, name) VALUES (public.test_uuid(3), 'Club antrenor')$$) = '42501', 'clubs_insert: a COACH cannot insert a club');
SELECT public.test_act_as(9);
SELECT public.test_assert(public.test_try($$INSERT INTO public.clubs (owner_user_id, name) VALUES (public.test_uuid(9), 'Club cont club')$$) = '42501', 'clubs_insert: a CLUB account cannot insert a club');
SELECT public.test_act_as(5);
SELECT public.test_assert(public.test_try($$INSERT INTO public.clubs (owner_user_id, name) VALUES (public.test_uuid(7), 'Club admin')$$) = 'OK', 'clubs_insert: an active ADMIN inserts a club');
RESET ROLE;
SELECT public.test_assert(NOT EXISTS (SELECT FROM public.clubs WHERE owner_user_id IN (public.test_uuid(3), public.test_uuid(4), public.test_uuid(9)))
    AND EXISTS (SELECT FROM public.clubs WHERE owner_user_id = public.test_uuid(7) AND name = 'Club admin'), 'clubs_insert: only the ADMIN insert created a club');
SELECT set_config('request.jwt.claim.sub', '', false), set_config('request.jwt.claims', '', false);
SET ROLE service_role;
SELECT public.test_assert(public.test_create_club(3, 'Club membru') = 'OK', 'create_own_club still works through service_role with the tightened policy');
RESET ROLE;
SELECT public.test_assert((SELECT approved_at IS NULL FROM public.clubs WHERE owner_user_id = public.test_uuid(3)), 'the service-role club is pending approval');
SELECT public.test_assert((SELECT anaf_verified_at IS NULL AND anaf_checked_name IS NULL FROM public.clubs WHERE owner_user_id = public.test_uuid(3)),
    'a club created while ANAF was unreachable has no ANAF state');
\endif
RESET ROLE;
SELECT set_config('request.jwt.claim.sub', '', false), set_config('request.jwt.claims', '', false);

\o
SELECT count(*) AS passed_assertions FROM public.test_results;

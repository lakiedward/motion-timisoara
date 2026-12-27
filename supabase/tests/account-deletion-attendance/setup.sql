ALTER TABLE auth.users ADD COLUMN IF NOT EXISTS phone TEXT;
CREATE FUNCTION public.test_id(i INT) RETURNS UUID LANGUAGE sql IMMUTABLE AS $$ SELECT md5(i::TEXT)::UUID $$;
SET session_replication_role = replica;
INSERT INTO auth.users(id, email) SELECT public.test_id(i), 'p' || i || '@local.test' FROM generate_series(1, 12) i;
INSERT INTO public.profiles(id, email, name, role, enabled)
SELECT public.test_id(i), 'p' || i || '@local.test', 'Cont ' || i, CASE i WHEN 12 THEN 'COACH' ELSE 'PARENT' END, true
FROM generate_series(1, 12) i;
INSERT INTO public.courses(id, name, sport_id, coach_id, location_id, active)
VALUES (public.test_id(20), 'Curs', public.test_id(21), public.test_id(12), public.test_id(22), true);
INSERT INTO public.course_occurrences(id, course_id, starts_at, ends_at)
VALUES (public.test_id(23), public.test_id(20), now() - INTERVAL '5 minutes', now() + INTERVAL '2 hours');
INSERT INTO public.coach_entrance_codes(coach_id, token) VALUES (public.test_id(12), repeat('a', 32));
INSERT INTO public.children(id, parent_id, name, birth_date)
SELECT public.test_id(100 * n + i), public.test_id(i), 'Copil', '2016-05-17' FROM generate_series(1, 6) i, generate_series(1, 2) n;
INSERT INTO public.enrollments(id, kind, entity_id, child_id, status, purchased_sessions, remaining_sessions)
SELECT public.test_id(1000 + 100 * n + i), 'COURSE', public.test_id(20), public.test_id(100 * n + i), 'ACTIVE', 5, 5
FROM generate_series(1, 6) i, generate_series(1, 2) n;
SET session_replication_role = origin;

CREATE FUNCTION public.test_delete(i INT) RETURNS TEXT LANGUAGE plpgsql AS $$
BEGIN
    PERFORM set_config('request.jwt.claim.sub', public.test_id(i)::TEXT, true);
    SET LOCAL ROLE authenticated;
    RETURN public.delete_my_account() ->> 'mode';
END $$;
CREATE FUNCTION public.test_attend(i INT, way TEXT) RETURNS JSONB LANGUAGE plpgsql AS $$
BEGIN
    IF way = 'parent' THEN
        PERFORM set_config('request.jwt.claim.sub', public.test_id(i)::TEXT, true);
        RETURN public.entrance_checkin(repeat('a', 32), public.test_id(23), public.test_id(100 + i), gen_random_uuid());
    END IF;
    RETURN public.record_attendance_transaction(public.test_id(12), jsonb_build_object('requestId', gen_random_uuid(),
        'occurrenceId', public.test_id(23), 'status', 'PRESENT') || CASE way
        WHEN 'one' THEN jsonb_build_object('childId', public.test_id(100 + i))
        ELSE jsonb_build_object('onlyUnmarked', true, 'childIds', jsonb_build_array(public.test_id(200 + i), public.test_id(100 + i))) END);
END $$;
CREATE FUNCTION public.test_hold() RETURNS TRIGGER LANGUAGE plpgsql AS $$
BEGIN
    IF current_setting('test.hold', true) = TG_TABLE_NAME THEN PERFORM pg_sleep(2); END IF;
    RETURN NEW;
END $$;
CREATE TRIGGER test_hold BEFORE INSERT ON public.attendance_accounting FOR EACH ROW EXECUTE FUNCTION public.test_hold();
CREATE TRIGGER test_hold AFTER UPDATE OF status ON public.enrollments FOR EACH ROW EXECUTE FUNCTION public.test_hold();

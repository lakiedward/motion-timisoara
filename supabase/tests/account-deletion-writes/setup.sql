ALTER TABLE auth.users ADD COLUMN IF NOT EXISTS phone TEXT;
CREATE FUNCTION public.test_id(i INT) RETURNS UUID LANGUAGE sql IMMUTABLE AS $$ SELECT md5(i::TEXT)::UUID $$;
SET session_replication_role = replica;
INSERT INTO auth.users(id, email) SELECT public.test_id(i), 'p' || i || '@local.test' FROM generate_series(1, 12) i;
INSERT INTO public.profiles(id, email, name, role, enabled)
SELECT public.test_id(i), 'p' || i || '@local.test', 'Cont ' || i, CASE i WHEN 12 THEN 'ADMIN' ELSE 'PARENT' END, true
FROM generate_series(1, 12) i;
INSERT INTO public.activities(id, name, sport_id, coach_id, location_id, activity_date, start_time, end_time, price)
SELECT public.test_id(i), 'Activitate', public.test_id(21), public.test_id(12), public.test_id(22),
    (now() AT TIME ZONE 'Europe/Bucharest')::DATE, '00:00', '23:59', 0
FROM generate_series(30, 31) i;
INSERT INTO public.children(id, parent_id, name, birth_date)
SELECT public.test_id(100 * n + i), public.test_id(i), 'Copil', '2016-05-17' FROM generate_series(1, 6) i, generate_series(1, 2) n;
INSERT INTO public.enrollments(id, kind, entity_id, child_id, status)
SELECT public.test_id(1000 + 100 * n + i), 'ACTIVITY', public.test_id(30), public.test_id(100 * n + i), 'ACTIVE'
FROM generate_series(1, 6) i, generate_series(1, 2) n;
INSERT INTO public.checkout_acceptances(user_id, kind, entity_id, enrollment_ids, payment_method, terms_version, terms_sha256)
SELECT public.test_id(i), 'ACTIVITY', public.test_id(30), ARRAY[public.test_id(1100 + i)], 'CASH', '1.0', repeat('a', 64)
FROM generate_series(1, 6) i;
SET session_replication_role = origin;

CREATE FUNCTION public.test_delete(i INT) RETURNS TEXT LANGUAGE plpgsql AS $$
BEGIN
    PERFORM set_config('request.jwt.claim.sub', public.test_id(i)::TEXT, true);
    SET LOCAL ROLE authenticated;
    RETURN public.delete_my_account() ->> 'mode';
END $$;
CREATE FUNCTION public.test_enroll(i INT) RETURNS TEXT LANGUAGE plpgsql AS $$
DECLARE
    v_child UUID := public.test_id(100 + i);
    v_activity UUID := public.test_id(31);
BEGIN
    SET LOCAL ROLE service_role;
    RETURN 'enrolled ' || jsonb_array_length(public.save_enrollment_batch(public.test_id(i), 'ACTIVITY', v_activity, 'CASH',
        jsonb_build_array(jsonb_build_object('childId', v_child, 'amount', 0, 'currency', 'RON', 'priceVersion', repeat('a', 64),
            'snapshot', jsonb_build_object('schemaVersion', 1, 'kind', 'ACTIVITY', 'entityId', v_activity, 'childId', v_child,
                'sourceUnitAmount', 0, 'sourceCurrency', 'RON', 'quantity', 1, 'eurRonRateMicros', NULL,
                'amount', 0, 'currency', 'RON', 'priceVersion', repeat('a', 64))))) -> 'enrollmentIds');
END $$;
CREATE FUNCTION public.test_attend(i INT) RETURNS TEXT LANGUAGE plpgsql AS $$
BEGIN
    PERFORM set_config('request.jwt.claim.sub', public.test_id(12)::TEXT, true);
    SET LOCAL ROLE authenticated;
    RETURN 'marked ' || public.record_activity_attendance(public.test_id(30),
        ARRAY(SELECT id FROM (VALUES (public.test_id(100 + i)), (public.test_id(200 + i))) c(id) ORDER BY id DESC), 'PRESENT');
END $$;
CREATE FUNCTION public.test_consent(i INT) RETURNS TEXT LANGUAGE plpgsql AS $$
BEGIN
    PERFORM set_config('request.jwt.claim.sub', public.test_id(i)::TEXT, true);
    SET LOCAL ROLE authenticated;
    RETURN 'given ' || (public.set_child_health_consent(public.test_id(100 + i), true, '1.0') IS NOT NULL);
END $$;
CREATE FUNCTION public.test_hold() RETURNS TRIGGER LANGUAGE plpgsql AS $$
BEGIN
    IF current_setting('test.hold', true) = TG_TABLE_NAME THEN PERFORM pg_sleep(1.5); END IF;
    RETURN NEW;
END $$;
CREATE TRIGGER test_hold AFTER INSERT ON public.payments FOR EACH ROW EXECUTE FUNCTION public.test_hold();
CREATE TRIGGER test_hold AFTER INSERT ON public.activity_attendance FOR EACH ROW EXECUTE FUNCTION public.test_hold();
CREATE TRIGGER test_hold BEFORE INSERT ON public.child_consent_events FOR EACH ROW EXECUTE FUNCTION public.test_hold();
CREATE TRIGGER test_hold AFTER UPDATE OF status ON public.enrollments FOR EACH ROW EXECUTE FUNCTION public.test_hold();

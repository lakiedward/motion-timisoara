CREATE FUNCTION public.test_traces(p_text TEXT) RETURNS TEXT[] LANGUAGE plpgsql AS $$
DECLARE relation REGCLASS; found BOOLEAN; traces TEXT[] := '{}';
BEGIN
    FOR relation IN
        SELECT c.oid::REGCLASS FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
        WHERE c.relkind = 'r' AND n.nspname IN ('public', 'private', 'auth') AND c.relname <> 'test_cases'
    LOOP
        EXECUTE format('SELECT EXISTS (SELECT 1 FROM %s t WHERE strpos(t::TEXT, $1) > 0)', relation)
            INTO found USING p_text;
        IF found THEN traces := traces || relation::TEXT; END IF;
    END LOOP;
    RETURN traces;
END $$;

DO $$
DECLARE
    test public.test_cases;
    result JSONB;
    before JSONB;
    after JSONB;
    paid JSONB;
BEGIN
    FOR test IN SELECT * FROM public.test_cases WHERE mode <> 'kept' ORDER BY i LOOP
        SELECT to_jsonb(r) - 'adult_birth_date' INTO before
            FROM public.competition_registrations r WHERE r.enrollment_id = test.enrollment_id;
        SELECT to_jsonb(p) - 'pricing_snapshot' - 'updated_at' INTO paid
            FROM public.payments p WHERE p.enrollment_id = test.enrollment_id;
        PERFORM set_config('request.jwt.claim.sub', public.test_id(test.i)::TEXT, true);
        SET LOCAL ROLE authenticated;
        result := public.delete_my_account();
        RESET ROLE;
        SET CONSTRAINTS ALL IMMEDIATE;
        SET CONSTRAINTS ALL DEFERRED;
        ASSERT result->>'mode' = test.mode, test.label || ': ' || result;
        SELECT to_jsonb(r) - 'adult_birth_date' INTO after
            FROM public.competition_registrations r WHERE r.enrollment_id = test.enrollment_id;
        IF test.mode = 'deleted' THEN
            ASSERT after IS NULL AND NOT EXISTS (SELECT 1 FROM public.profiles WHERE id = public.test_id(test.i)), test.label;
        ELSE
            ASSERT after = before, test.label || ': registration changed';
            ASSERT (SELECT adult_birth_date IS NULL FROM public.competition_registrations
                WHERE enrollment_id = test.enrollment_id), test.label || ': birth date kept';
            ASSERT (SELECT deleted_at IS NOT NULL AND name = 'Cont șters' FROM public.profiles
                WHERE id = public.test_id(test.i)), test.label;
            ASSERT (SELECT status = 'CANCELLED' FROM public.enrollments WHERE id = test.enrollment_id), test.label;
            ASSERT (SELECT NOT pricing_snapshot ? 'adultBirthDate'
                    AND public.valid_enrollment_price_snapshot(pricing_snapshot, amount, currency)
                FROM public.payments WHERE enrollment_id = test.enrollment_id), test.label || ': payment snapshot';
            IF test.paid THEN
                ASSERT (SELECT to_jsonb(p) - 'pricing_snapshot' - 'updated_at' = paid
                    FROM public.payments p WHERE p.enrollment_id = test.enrollment_id), test.label || ': payment changed';
            END IF;
            ASSERT (SELECT count(*) = (test.place IS NOT NULL)::INT FROM public.competition_podium_results r
                WHERE r.registration_id = (before->>'id')::UUID), test.label || ': result changed';
        END IF;
        ASSERT public.test_traces('person' || test.i || '@') = '{}', test.label || ': email left in '
            || public.test_traces('person' || test.i || '@')::TEXT;
        ASSERT public.test_traces('Test' || test.i || '"') = '{}'
            AND NOT EXISTS (SELECT 1 FROM public.profiles WHERE name = 'Nume Test' || test.i)
            AND NOT EXISTS (SELECT 1 FROM public.children WHERE name = 'Copil Test' || test.i), test.label || ': name left';
        RAISE NOTICE '% -> %', test.label, result->>'mode';
    END LOOP;

    ASSERT (SELECT count(*) = 1 FROM public.competition_registrations WHERE adult_birth_date IS NOT NULL);
    ASSERT (SELECT count(*) = 1 FROM public.payments WHERE pricing_snapshot::TEXT LIKE '%1983-04-19%');
    ASSERT public.test_traces('1983-04-19') <@ ARRAY['competition_registrations', 'payments'],
        public.test_traces('1983-04-19')::TEXT;
    ASSERT public.test_traces('2016-05-17') = '{}', public.test_traces('2016-05-17')::TEXT;
END $$;

SET ROLE anon;
DO $$ BEGIN
    ASSERT (SELECT array_agg(participant_name) = ARRAY['Nume Test10']
        FROM public.get_published_competition_podium(md5('30')::UUID)), 'published names';
END $$;
RESET ROLE;

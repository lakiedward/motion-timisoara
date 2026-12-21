BEGIN;
CREATE FUNCTION public.test_total(VARIADIC names TEXT[]) RETURNS BIGINT LANGUAGE plpgsql SECURITY DEFINER AS $$
DECLARE name TEXT; total BIGINT := 0; part BIGINT;
BEGIN
    FOREACH name IN ARRAY names LOOP
        EXECUTE format('SELECT count(*) FROM public.%I', name) INTO part;
        total := total + part;
    END LOOP;
    RETURN total;
END $$;
CREATE FUNCTION public.test_total() RETURNS BIGINT LANGUAGE sql AS $$
    SELECT public.test_total('children', 'enrollments', 'payments', 'payment_refunds', 'attendance', 'activity_attendance',
        'camp_participation', 'competition_registrations', 'competition_podium_results')
$$;
DO $$
DECLARE scenario RECORD; person RECORD; before BIGINT; removed UUID; code TEXT; info TEXT;
BEGIN
    FOR person IN SELECT * FROM (VALUES (3, 'authenticated'), (3, 'service_role'), (1, 'authenticated')) actor(i, role) LOOP
        PERFORM set_config('request.jwt.claim.sub', public.test_id(person.i)::TEXT, true);
        FOR scenario IN SELECT * FROM public.test_cases ORDER BY i LOOP
            CONTINUE WHEN NOT scenario.kept AND person.i = 3;
            before := public.test_total();
            removed := NULL;
            BEGIN
                EXECUTE format('SET LOCAL ROLE %I', person.role);
                DELETE FROM public.children WHERE id = public.test_id(100 + scenario.i) RETURNING id INTO removed;
                code := 'deleted';
            EXCEPTION WHEN foreign_key_violation THEN
                GET STACKED DIAGNOSTICS info = PG_EXCEPTION_HINT;
                code := info;
            END;
            RESET ROLE;
            IF scenario.kept THEN
                ASSERT code = 'child_has_history' AND public.test_total() = before,
                    format('%s %s as %s: %s', scenario.kind, scenario.label, person.role, code);
            ELSE
                ASSERT code = 'deleted' AND removed = public.test_id(100 + scenario.i)
                    AND NOT EXISTS (SELECT 1 FROM public.payments WHERE id = public.test_id(300 + scenario.i))
                    AND NOT EXISTS (SELECT 1 FROM public.enrollments WHERE id = public.test_id(200 + scenario.i)),
                    format('%s %s as %s: %s', scenario.kind, scenario.label, person.role, code);
            END IF;
        END LOOP;
    END LOOP;

    PERFORM set_config('request.jwt.claim.sub', public.test_id(2)::TEXT, true);
    SET LOCAL ROLE authenticated;
    DELETE FROM public.children WHERE id = public.test_id(101);
    ASSERT NOT has_function_privilege('authenticated', 'private.child_has_history(uuid)', 'EXECUTE');
    PERFORM public.delete_my_account();
    RESET ROLE;
    ASSERT (SELECT count(*) = 0 FROM public.profiles WHERE id = public.test_id(2) AND deleted_at IS NULL);
    BEGIN
        DELETE FROM auth.users WHERE id = public.test_id(1);
        RAISE EXCEPTION 'A direct account removal erased collected payments' USING ERRCODE = 'XX000';
    EXCEPTION WHEN foreign_key_violation THEN NULL;
    END;
END $$;
ROLLBACK;

CREATE FUNCTION public.test_traces(p_text TEXT) RETURNS TEXT[] LANGUAGE plpgsql AS $$
DECLARE
    v_table REGCLASS;
    v_found BOOLEAN;
    v_traces TEXT[] := '{}';
BEGIN
    FOR v_table IN SELECT c.oid::REGCLASS FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
        WHERE c.relkind = 'r' AND n.nspname IN ('public', 'private', 'auth') LOOP
        EXECUTE format('SELECT EXISTS (SELECT 1 FROM %s t WHERE strpos(t::TEXT, $1) > 0)', v_table) INTO v_found USING p_text;
        IF v_found THEN v_traces := v_traces || v_table::TEXT; END IF;
    END LOOP;
    RETURN v_traces;
END $$;

SELECT public.test_register('{}', 4, 'CASH', terms), public.test_register('{}', 5, 'CARD', terms, 1005, 0)
FROM (SELECT jsonb_build_object('termsVersion', '1.6', 'termsSha256', repeat('a', 64), 'clientTermsVersion', '1.6') AS terms) t;

DO $$
DECLARE
    v_account INT;
    v_result JSONB;
BEGIN
    ASSERT cardinality(public.test_traces('1983-04-19')) > 0;
    ASSERT (SELECT array_agg(payment.status || payment.amount ORDER BY payment.amount, payment.method) FROM public.payments payment
        JOIN public.enrollments enrollment ON enrollment.id = payment.enrollment_id WHERE enrollment.adult_profile_id IS NOT NULL)
        = ARRAY['SUCCEEDED0', 'PENDING5000', 'PENDING5000'];
    FOREACH v_account IN ARRAY ARRAY[2, 4, 5] LOOP
        PERFORM set_config('request.jwt.claim.sub', public.test_id(v_account)::TEXT, true);
        SET LOCAL ROLE authenticated;
        v_result := public.delete_my_account();
        RESET ROLE;
        SET CONSTRAINTS ALL IMMEDIATE;
        SET CONSTRAINTS ALL DEFERRED;
        ASSERT v_result ->> 'mode' = 'anonymized', v_account || ': ' || v_result;
        ASSERT (SELECT deleted_at IS NOT NULL AND name = 'Cont șters' FROM public.profiles WHERE id = public.test_id(v_account));
        ASSERT EXISTS (SELECT 1 FROM public.checkout_acceptances WHERE user_id = public.test_id(v_account));
        ASSERT public.test_traces('p' || v_account || '@local.test') = '{}', public.test_traces('p' || v_account || '@local.test')::TEXT;
        ASSERT public.test_traces('Cont ' || v_account) = '{}', public.test_traces('Cont ' || v_account)::TEXT;
    END LOOP;
    ASSERT public.test_traces('1983-04-19') = '{}', public.test_traces('1983-04-19')::TEXT;
END $$;

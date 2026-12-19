DO $$
BEGIN
    ASSERT NOT has_function_privilege('authenticated', 'public.save_competition_registration_with_acceptance(uuid,uuid,text,jsonb,jsonb,jsonb)', 'EXECUTE');
    ASSERT NOT has_function_privilege('anon', 'public.save_competition_registration_with_acceptance(uuid,uuid,text,jsonb,jsonb,jsonb)', 'EXECUTE');
    ASSERT NOT EXISTS (SELECT 1 FROM public.checkout_acceptances), 'older registrations get no record';
END $$;

SET ROLE service_role;
DO $$
DECLARE
    terms JSONB := jsonb_build_object('termsVersion', '1.6', 'termsSha256', repeat('a', 64), 'clientTermsVersion', '1.6');
    bad JSONB;
    result JSONB;
    proof public.checkout_acceptances;
BEGIN
    FOREACH bad IN ARRAY ARRAY[NULL, '[]', '{}', terms - 'termsSha256', terms || '{"termsSha256":"x"}'] LOOP
        BEGIN
            PERFORM public.test_register(ARRAY[201, 202], NULL, 'CASH', bad);
            RAISE EXCEPTION 'accepted %', bad USING ERRCODE = 'P0001';
        EXCEPTION WHEN invalid_parameter_value OR not_null_violation OR check_violation THEN NULL;
        END;
    END LOOP;
    ASSERT (SELECT count(*) FROM public.enrollments) = 1 AND (SELECT count(*) FROM public.payments) = 0, 'nothing is saved without the proof';

    result := public.test_register(ARRAY[201, 202], NULL, 'CASH', terms);
    SELECT * INTO STRICT proof FROM public.checkout_acceptances;
    ASSERT to_jsonb(proof.enrollment_ids) = result -> 'enrollmentIds' AND cardinality(proof.enrollment_ids) = 2;
    ASSERT (proof.user_id, proof.kind, proof.entity_id, proof.payment_method, proof.terms_version, proof.terms_sha256, proof.client_terms_version)
        = (public.test_id(1), 'COMPETITION', public.test_id(1000), 'CASH', '1.6', repeat('a', 64), '1.6');
    ASSERT proof.accepted_at = now() AND num_nonnulls(proof.rules_source, proof.rules_sha256, to_jsonb(proof) ->> 'rules_text') = 0;

    BEGIN
        PERFORM public.test_register(ARRAY[201], NULL, 'CASH', terms);
        RAISE EXCEPTION 'duplicate accepted' USING ERRCODE = 'P0001';
    EXCEPTION WHEN check_violation THEN NULL;
    END;
    ASSERT (SELECT count(*) FROM public.checkout_acceptances) = 1, 'a refused registration leaves no proof';

    PERFORM public.test_register('{}', 2, 'CARD', terms);
    ASSERT EXISTS (SELECT 1 FROM public.checkout_acceptances WHERE user_id = public.test_id(2) AND payment_method = 'CARD');
END $$;
RESET ROLE;

SET request.jwt.claim.sub = 'c4ca4238-a0b9-2382-0dcc-509a6f75849b';
SET ROLE authenticated;
DO $$
BEGIN
    ASSERT (SELECT count(*) FROM public.checkout_acceptances) = 1, 'the account sees only its own proof';
END $$;
RESET ROLE;

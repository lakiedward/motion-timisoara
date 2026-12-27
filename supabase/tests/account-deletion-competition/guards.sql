CREATE FUNCTION public.test_refused(p_statement TEXT) RETURNS VOID LANGUAGE plpgsql AS $$
BEGIN
    EXECUTE p_statement;
    SET CONSTRAINTS ALL IMMEDIATE;
    RAISE EXCEPTION 'accepted: %', p_statement USING ERRCODE = 'P0004';
EXCEPTION WHEN check_violation OR invalid_parameter_value THEN NULL;
END $$;
GRANT EXECUTE ON FUNCTION public.test_refused(TEXT) TO service_role;

DO $$
DECLARE
    kept UUID := (SELECT r.id FROM public.competition_registrations r JOIN public.test_cases USING (enrollment_id) WHERE i = 10);
    erased UUID := (SELECT r.id FROM public.competition_registrations r JOIN public.test_cases USING (enrollment_id) WHERE i = 5);
    child UUID := (SELECT r.id FROM public.competition_registrations r JOIN public.test_cases USING (enrollment_id) WHERE i = 1);
    target UUID;
    change TEXT;
BEGIN
    SET LOCAL ROLE service_role;
    FOREACH target IN ARRAY ARRAY[kept, erased, child] LOOP
        FOREACH change IN ARRAY ARRAY[
            'adult_birth_date = ''1990-01-01''', 'adult_birth_date = NULL, age_at_registration = 40',
            'adult_birth_date = NULL, accepted_price_bani = 1', 'category_name_snapshot = ''Alta''',
            'adult_birth_date = NULL, registered_at = now()', 'category_id = gen_random_uuid()',
            'adult_birth_date = NULL, adult_profile_id = ' || quote_literal(public.test_id(12))
        ] LOOP
            PERFORM public.test_refused(format('UPDATE public.competition_registrations SET %s WHERE id = %L', change, target));
        END LOOP;
    END LOOP;
    PERFORM public.test_refused(format('UPDATE public.competition_registrations SET adult_birth_date = NULL WHERE id = %L', kept));
    PERFORM public.test_refused(format('UPDATE public.competition_registrations SET adult_birth_date = NULL WHERE id = %L', child));

    PERFORM public.test_refused(format($q$UPDATE public.payments SET pricing_snapshot =
        pricing_snapshot - 'adultBirthDate' || jsonb_build_object('priceVersion', public.competition_price_version(
            (pricing_snapshot->>'entityId')::UUID, (pricing_snapshot->>'adultProfileId')::UUID,
            (pricing_snapshot->>'categoryId')::UUID, (pricing_snapshot->>'routeId')::UUID, NULL, amount))
        WHERE enrollment_id = (SELECT enrollment_id FROM public.test_cases WHERE i = %s)$q$, 10));
    PERFORM public.test_refused($q$UPDATE public.payments SET pricing_snapshot = pricing_snapshot - 'adultBirthDate'
        WHERE enrollment_id = (SELECT enrollment_id FROM public.test_cases WHERE i = 10)$q$);
    PERFORM public.test_refused($q$UPDATE public.payments SET pricing_snapshot = pricing_snapshot || '{"adultBirthDate":"1990-01-01"}'
        WHERE enrollment_id = (SELECT enrollment_id FROM public.test_cases WHERE i = 5)$q$);
    PERFORM public.test_refused($q$UPDATE public.payments SET amount = 1
        WHERE enrollment_id = (SELECT enrollment_id FROM public.test_cases WHERE i = 5)$q$);
    PERFORM public.test_refused($q$INSERT INTO public.payments(enrollment_id, method, amount, currency, status, pricing_snapshot)
        SELECT kept.enrollment_id, 'CASH', 5000, 'RON', 'PENDING', erased.pricing_snapshot || jsonb_build_object(
            'adultProfileId', public.test_id(10), 'priceVersion', public.competition_price_version(
                public.test_id(30), public.test_id(10), public.test_id(42), public.test_id(31), NULL, 5000))
        FROM public.test_cases kept, public.payments erased JOIN public.test_cases USING (enrollment_id)
        WHERE kept.i = 10 AND test_cases.i = 5$q$);
    RESET ROLE;
END $$;

BEGIN;
UPDATE public.competitions SET start_at = now() + INTERVAL '2 days', end_at = now() + INTERVAL '3 days',
    registration_deadline_at = now() + INTERVAL '1 day';
SET LOCAL ROLE service_role;
SELECT public.test_refused(format('SELECT public.save_competition_registration(%L, %L, ''CASH'', %L)',
    public.test_id(12), public.test_id(30), jsonb_build_array(
        (quote - 'adultBirthDate') || jsonb_build_object('snapshot', (quote->'snapshot') - 'adultBirthDate'))))
FROM (SELECT public.test_quote(true, public.test_id(12), 5000, DATE '1983-04-19') AS quote) q;
ROLLBACK;

BEGIN;
SET LOCAL ROLE service_role;
DO $$
DECLARE target public.payments;
BEGIN
    SELECT p.* INTO target FROM public.payments p JOIN public.test_cases USING (enrollment_id) WHERE i = 5;
    PERFORM public.begin_payment_refund('PAYMENT', target.id, 5000, 'Cont șters', public.test_id(12), false);
    ASSERT (SELECT status = 'REFUNDED' AND amount_refunded = 5000 FROM public.payments WHERE id = target.id);
END $$;
ROLLBACK;

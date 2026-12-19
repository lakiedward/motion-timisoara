\set ON_ERROR_STOP on
BEGIN;
CREATE FUNCTION pg_temp.u(i INT) RETURNS UUID LANGUAGE sql AS $$ SELECT md5(i::TEXT)::UUID $$;
SET LOCAL session_replication_role = replica;
INSERT INTO public.children(id, parent_id, name, birth_date) VALUES (pg_temp.u(61), pg_temp.u(5), 'Test', '2018-01-01');
SET LOCAL session_replication_role = origin;
CREATE FUNCTION pg_temp.enroll(terms TEXT, accepted TEXT) RETURNS JSONB LANGUAGE sql AS $$
    SELECT public.save_enrollment_batch_with_acceptance(pg_temp.u(5), 'CAMP', pg_temp.u(21), 'CASH', jsonb_build_array(
        jsonb_build_object('childId', pg_temp.u(61), 'amount', 12000, 'currency', 'RON', 'priceVersion', repeat('a', 64),
            'depositMode', c.deposit_mode, 'depositValue', c.deposit_value, 'depositTermsVersion', terms,
            'snapshot', jsonb_build_object('childId', pg_temp.u(61), 'schemaVersion', 1, 'kind', 'CAMP', 'entityId', pg_temp.u(21),
                'sourceUnitAmount', 12000, 'sourceCurrency', 'RON', 'quantity', 1, 'eurRonRateMicros', NULL,
                'amount', 12000, 'currency', 'RON', 'priceVersion', repeat('a', 64)))), NULL,
        jsonb_strip_nulls(jsonb_build_object('termsVersion', '1.0', 'termsSha256', repeat('a', 64), 'depositTermsVersion', accepted)))
    FROM public.camps c WHERE c.id = pg_temp.u(21)
$$;
DO $$
DECLARE
    version TEXT := (SELECT deposit_terms_version FROM public.camps WHERE id = pg_temp.u(21));
    before BIGINT := (SELECT count(*) FROM public.enrollments);
    accepted TEXT;
    detail TEXT;
BEGIN
    ASSERT version IS NOT NULL;
    SET LOCAL ROLE service_role;
    FOREACH accepted IN ARRAY ARRAY[NULL, repeat('b', 64)] LOOP
        BEGIN
            PERFORM pg_temp.enroll(version, accepted);
            RAISE EXCEPTION 'accepted without the current conditions' USING ERRCODE = 'P0004';
        EXCEPTION WHEN check_violation THEN
            GET STACKED DIAGNOSTICS detail = PG_EXCEPTION_DETAIL;
            ASSERT detail = 'DEPOSIT_TERMS_CHANGED', detail;
        END;
    END LOOP;
    RESET ROLE;
    ASSERT (SELECT count(*) = before FROM public.enrollments);
END $$;
SAVEPOINT conditions;
SET LOCAL ROLE service_role;
SELECT pg_temp.enroll((SELECT deposit_terms_version FROM public.camps WHERE id = pg_temp.u(21)),
    (SELECT deposit_terms_version FROM public.camps WHERE id = pg_temp.u(21))) IS NOT NULL;
RESET ROLE;
DO $$ BEGIN
    ASSERT (SELECT count(*) = 1 FROM public.checkout_acceptances a
        JOIN public.payments p ON p.enrollment_id = ANY (a.enrollment_ids)
        WHERE a.user_id = pg_temp.u(5) AND a.deposit_terms_version = p.deposit_terms_version
          AND p.deposit_terms ->> 'refund' = 'V1');
END $$;
ROLLBACK TO conditions;
SET LOCAL session_replication_role = replica;
UPDATE public.camps SET deposit_terms = '{}', deposit_terms_version = NULL WHERE id = pg_temp.u(21);
SET LOCAL session_replication_role = origin;
SET LOCAL ROLE service_role;
SELECT pg_temp.enroll(NULL, NULL) IS NOT NULL;
RESET ROLE;
DO $$ BEGIN
    ASSERT (SELECT count(*) = 1 FROM public.checkout_acceptances
        WHERE user_id = pg_temp.u(5) AND deposit_terms_version IS NULL);
    ASSERT (SELECT count(*) = 1 FROM public.payments p JOIN public.enrollments e ON e.id = p.enrollment_id
        WHERE e.child_id = pg_temp.u(61) AND p.deposit_amount = 3000);
END $$;
ROLLBACK;
\echo 'Separate deposit acceptance passed'

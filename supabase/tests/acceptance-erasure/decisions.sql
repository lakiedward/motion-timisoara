BEGIN;
SET LOCAL session_replication_role = replica;
ALTER TABLE public.checkout_acceptances DROP CONSTRAINT checkout_acceptances_kind_check;
ALTER TABLE public.payments DROP CONSTRAINT payments_price_snapshot_check;
UPDATE public.checkout_acceptances SET kind = 'COMPETITION' WHERE id = public.test_id(511);

CREATE FUNCTION pg_temp.expect(i INT, p_expected TEXT, p_known TEXT DEFAULT NULL, p_closed TEXT[] DEFAULT '{}') RETURNS VOID LANGUAGE plpgsql AS $$
DECLARE
    v_review JSONB := private.review_acceptance(public.test_id(500 + i), p_known, p_closed);
    v_actual TEXT := concat_ws(' ', v_review ->> 'decision', v_review ->> 'reason',
        (v_review ->> 'keep_until')::DATE - private.acceptance_retention()::INTERVAL - public.test_day(0)::TIMESTAMP,
        CASE WHEN (v_review ->> 'ask_organizer')::BOOLEAN THEN 'ask' END);
BEGIN
    IF v_actual IS DISTINCT FROM p_expected THEN
        RAISE EXCEPTION 'case %: expected %, got % from %', i, p_expected, v_actual, v_review;
    END IF;
END $$;
DO $$
DECLARE
    kept CONSTANT TEXT := 'KEEP PAID_OR_PARTICIPATED ';
BEGIN
    PERFORM pg_temp.expect(1, 'ERASE ask');
    PERFORM pg_temp.expect(1, 'KEEP DISPUTE', 'DISPUTE');
    PERFORM pg_temp.expect(1, kept || '-10 days', 'PARTICIPATION');
    INSERT INTO public.activity_attendance(activity_id, child_id, status, recorded_at) VALUES (public.test_id(32), public.test_id(201), 'ABSENT', now());
    PERFORM pg_temp.expect(1, 'ERASE ask');
    UPDATE public.activity_attendance SET status = 'PRESENT', recorded_at = now() - INTERVAL '10 days';
    PERFORM pg_temp.expect(1, kept || '-10 days');

    PERFORM pg_temp.expect(2, 'KEEP ENROLLMENT_ACTIVE');
    UPDATE public.enrollments SET status = 'CANCELLED' WHERE id = public.test_id(302);
    PERFORM pg_temp.expect(2, 'ERASE');
    UPDATE public.payments SET deposit_amount = 1000, deposit_paid_at = now(), pricing_snapshot = '{}' WHERE id = public.test_id(402);
    PERFORM pg_temp.expect(2, kept || '10 days');

    PERFORM pg_temp.expect(3, kept || '-395 days');
    PERFORM pg_temp.expect(4, 'ERASE');
    INSERT INTO public.payment_refunds(id, payment_id, method, amount, reason, status, origin, created_at, updated_at)
        VALUES (public.test_id(600), public.test_id(404), 'CARD', 100, 'Rambursare', 'pending', 'STRIPE', now() - INTERVAL '20 days', now() - INTERVAL '20 days');
    PERFORM pg_temp.expect(4, 'KEEP REFUND_OPEN');
    UPDATE public.payment_refunds SET status = 'succeeded';
    PERFORM pg_temp.expect(4, kept || '-20 days');
    UPDATE public.payment_refunds SET status = 'failed';
    PERFORM pg_temp.expect(4, 'ERASE');

    PERFORM pg_temp.expect(5, 'WAIT CARD_OPEN');
    PERFORM pg_temp.expect(5, 'WAIT CARD_OPEN', NULL, ARRAY['pi_other']);
    PERFORM pg_temp.expect(5, 'WAIT CARD_OPEN', NULL, NULL);
    PERFORM pg_temp.expect(5, 'ERASE', NULL, ARRAY['pi_5']);
    UPDATE public.payments SET release_requested_at = now() WHERE id = public.test_id(405);
    PERFORM pg_temp.expect(5, 'WAIT CARD_OPEN', NULL, ARRAY['pi_5']);
    UPDATE public.payments SET release_requested_at = NULL, release_confirmed_at = now() WHERE id = public.test_id(405);
    PERFORM pg_temp.expect(5, 'ERASE');

    UPDATE public.payments SET refund_required_at = now() WHERE id = public.test_id(406);
    PERFORM pg_temp.expect(6, 'KEEP REFUND_OPEN');

    PERFORM pg_temp.expect(7, 'ERASE ask');
    INSERT INTO public.camp_participation(enrollment_id, camp_id, arrived_at) VALUES (public.test_id(307), public.test_id(34), now() - INTERVAL '400 days');
    PERFORM pg_temp.expect(7, kept || '-395 days');

    PERFORM pg_temp.expect(8, 'ERASE');
    INSERT INTO public.attendance(occurrence_id, child_id, status) VALUES (public.test_id(37), public.test_id(208), 'ABSENT');
    PERFORM pg_temp.expect(8, 'ERASE');
    UPDATE public.attendance SET status = 'PRESENT' WHERE child_id = public.test_id(208);
    PERFORM pg_temp.expect(8, kept || '-30 days');
    PERFORM pg_temp.expect(9, 'KEEP ENROLLMENT_ACTIVE');
    PERFORM pg_temp.expect(10, 'ERASE ask');
    INSERT INTO public.monthly_payments(enrollment_id, month_year, amount, method, status, paid_at)
        VALUES (public.test_id(310), '2026-11', 100, 'CASH', 'SUCCEEDED', now() - INTERVAL '40 days');
    PERFORM pg_temp.expect(10, kept || '-40 days');
    PERFORM pg_temp.expect(11, 'ERASE ask');
    PERFORM pg_temp.expect(11, kept || '-2 days', 'PARTICIPATION');

    PERFORM pg_temp.expect(12, 'ERASE');
    UPDATE public.checkout_acceptances SET enrollment_ids = ARRAY[public.test_id(312), public.test_id(304)] WHERE id = public.test_id(512);
    PERFORM pg_temp.expect(12, kept || '10 days');
    UPDATE public.checkout_acceptances SET enrollment_ids = ARRAY[public.test_id(312), public.test_id(999)] WHERE id = public.test_id(512);
    PERFORM pg_temp.expect(12, 'WAIT RECORD_MISSING');
END $$;
ROLLBACK;

DO $$
DECLARE
    v_role TEXT;
BEGIN
    FOREACH v_role IN ARRAY ARRAY['anon', 'authenticated', 'service_role'] LOOP
        ASSERT NOT has_table_privilege(v_role, 'private.data_requests', 'SELECT, INSERT, UPDATE, DELETE');
        ASSERT NOT has_function_privilege(v_role, 'private.review_acceptance(uuid,text,text[])', 'EXECUTE');
        ASSERT NOT has_function_privilege(v_role, 'private.answer_acceptance_request(bigint,uuid,text,text,text[])', 'EXECUTE');
    END LOOP;
END $$;

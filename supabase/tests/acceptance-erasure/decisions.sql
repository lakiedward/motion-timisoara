BEGIN;
SET LOCAL session_replication_role = replica;
ALTER TABLE public.checkout_acceptances DROP CONSTRAINT checkout_acceptances_kind_check;
ALTER TABLE public.payments DROP CONSTRAINT payments_price_snapshot_check;
UPDATE public.checkout_acceptances SET kind = 'COMPETITION' WHERE id = public.test_id(511);

CREATE FUNCTION pg_temp.expect(i INT, p_expected TEXT, p_known TEXT DEFAULT NULL, p_closed TEXT[] DEFAULT '{}',
    p_known_on DATE DEFAULT NULL, p_dispute BOOLEAN DEFAULT false, p_received DATE DEFAULT NULL) RETURNS VOID LANGUAGE plpgsql AS $$
DECLARE
    v_review JSONB := private.review_acceptance(public.test_id(500 + i), p_known,
        coalesce(p_known_on, CASE p_known WHEN 'CHECKED' THEN public.test_day(0) END), p_closed, p_dispute, p_received);
    v_actual TEXT := concat_ws(' ', v_review ->> 'decision', v_review ->> 'reason',
        CASE WHEN v_review ->> 'reason' = 'RECORD_MISSING' THEN v_review ->> 'keep_until'
            ELSE ((v_review ->> 'keep_until')::DATE - private.acceptance_retention() - public.test_day(0)::TIMESTAMP)::TEXT END,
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
    PERFORM pg_temp.expect(1, 'KEEP DISPUTE', p_dispute => true);
    PERFORM pg_temp.expect(1, 'ERASE', 'CHECKED');
    PERFORM pg_temp.expect(1, kept || '-4 days', 'PARTICIPATION', p_known_on => public.test_day(-4));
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
    UPDATE public.payment_refunds SET updated_at = now();
    UPDATE public.payments SET updated_at = now() WHERE id = public.test_id(404);
    PERFORM pg_temp.expect(4, kept || '-20 days');
    UPDATE public.payment_refunds SET confirmed_at = now() - INTERVAL '15 days';
    PERFORM pg_temp.expect(4, kept || '-15 days');
    UPDATE public.payment_refunds SET status = 'failed';
    PERFORM pg_temp.expect(4, 'ERASE');
    UPDATE public.payments SET amount_refunded = 100 WHERE id = public.test_id(404);
    PERFORM pg_temp.expect(4, 'WAIT DATE_MISSING');
    UPDATE public.payments SET amount_refunded = 0, paid_at = NULL WHERE id = public.test_id(404);
    PERFORM pg_temp.expect(4, 'WAIT DATE_MISSING');
    PERFORM pg_temp.expect(4, 'WAIT DATE_MISSING', 'CHECKED');
    PERFORM pg_temp.expect(4, 'WAIT DATE_MISSING', 'PARTICIPATION');
    PERFORM pg_temp.expect(4, kept || '-12 days', 'PARTICIPATION', p_known_on => public.test_day(-12));
    UPDATE public.payments SET paid_at = now() - INTERVAL '1500 days' WHERE id = public.test_id(404);

    PERFORM pg_temp.expect(5, 'KEEP CARD_OPEN');
    PERFORM pg_temp.expect(5, 'KEEP CARD_OPEN', NULL, ARRAY['pi_other']);
    PERFORM pg_temp.expect(5, 'KEEP CARD_OPEN', NULL, NULL);
    PERFORM pg_temp.expect(5, 'ERASE', NULL, ARRAY['pi_5']);
    UPDATE public.payments SET release_requested_at = now() WHERE id = public.test_id(405);
    PERFORM pg_temp.expect(5, 'KEEP CARD_OPEN', NULL, ARRAY['pi_5']);
    UPDATE public.payments SET release_requested_at = NULL, release_confirmed_at = now() WHERE id = public.test_id(405);
    PERFORM pg_temp.expect(5, 'ERASE');

    INSERT INTO public.payments(id, enrollment_id, method, amount, currency, status, gateway_txn_id)
        VALUES (public.test_id(606), public.test_id(306), 'CARD', 5000, 'RON', 'FAILED', 'pi_old');
    PERFORM pg_temp.expect(6, kept || '10 days');
    UPDATE public.payments SET refund_required_at = now() WHERE id = public.test_id(406);
    PERFORM pg_temp.expect(6, 'KEEP REFUND_OPEN');
    INSERT INTO public.payment_refunds(id, payment_id, method, amount, reason, status, origin, created_at)
        VALUES (public.test_id(607), public.test_id(406), 'CARD', 100, 'Rambursare', 'succeeded', 'ADMIN', now() - INTERVAL '3 days');
    UPDATE public.payments SET status = 'PARTIAL', amount_refunded = 100 WHERE id = public.test_id(406);
    PERFORM pg_temp.expect(6, 'KEEP REFUND_OPEN');
    UPDATE public.payment_refunds SET amount = 5000 WHERE id = public.test_id(607);
    UPDATE public.payments SET status = 'REFUNDED', amount_refunded = 5000 WHERE id = public.test_id(406);
    PERFORM pg_temp.expect(6, kept || '10 days');
    UPDATE public.camps SET period_start = public.test_day(-1510), period_end = public.test_day(-1500) WHERE id = public.test_id(33);
    UPDATE public.payments SET paid_at = now() - INTERVAL '1500 days' WHERE id = public.test_id(406);
    PERFORM pg_temp.expect(6, kept || '-3 days');
    UPDATE public.payment_refunds SET created_at = now() - INTERVAL '1500 days' WHERE id = public.test_id(607);
    PERFORM pg_temp.expect(6, 'ERASE', NULL, ARRAY['pi_old']);
    UPDATE public.camps SET period_start = public.test_day(5), period_end = public.test_day(10) WHERE id = public.test_id(33);

    PERFORM pg_temp.expect(7, 'ERASE ask');
    INSERT INTO public.camp_participation(enrollment_id, camp_id, arrived_at) VALUES (public.test_id(307), public.test_id(34), now() - INTERVAL '400 days');
    PERFORM pg_temp.expect(7, kept || '-395 days');

    PERFORM pg_temp.expect(8, 'ERASE');
    INSERT INTO public.attendance(occurrence_id, child_id, status) VALUES (public.test_id(37), public.test_id(208), 'ABSENT');
    PERFORM pg_temp.expect(8, 'ERASE');
    INSERT INTO public.course_occurrences(id, course_id, starts_at, ends_at)
        VALUES (public.test_id(38), public.test_id(31), now() - INTERVAL '2 minutes', now() - INTERVAL '1 minute');
    PERFORM pg_temp.expect(8, 'ERASE ask');
    PERFORM pg_temp.expect(8, 'WAIT DATE_MISSING', 'PARTICIPATION');
    PERFORM pg_temp.expect(8, kept || '-6 days', 'PARTICIPATION', p_known_on => public.test_day(-6));
    UPDATE public.checkout_acceptances SET accepted_at = now() - INTERVAL '1300 days' WHERE id = public.test_id(508);
    PERFORM pg_temp.expect(8, 'ERASE', 'PARTICIPATION', p_known_on => public.test_day(-1200));
    UPDATE public.attendance SET status = 'PRESENT' WHERE child_id = public.test_id(208);
    PERFORM pg_temp.expect(8, kept || '-30 days');
    PERFORM pg_temp.expect(9, 'KEEP ENROLLMENT_ACTIVE');
    PERFORM pg_temp.expect(10, 'ERASE ask');
    INSERT INTO public.invoices(payment_id, invoice_type, issuer_type, created_at)
        VALUES (public.test_id(410), 'COURSE', 'COACH', now() - INTERVAL '60 days');
    PERFORM pg_temp.expect(10, kept || '-60 days');
    INSERT INTO public.monthly_payments(enrollment_id, month_year, amount, method, status, paid_at)
        VALUES (public.test_id(310), '2026-11', 100, 'CASH', 'SUCCEEDED', now() - INTERVAL '40 days');
    PERFORM pg_temp.expect(10, kept || '-40 days');
    UPDATE public.monthly_payments SET paid_at = NULL;
    PERFORM pg_temp.expect(10, 'WAIT DATE_MISSING');
    PERFORM pg_temp.expect(11, 'ERASE ask');
    PERFORM pg_temp.expect(11, kept || '-2 days', 'PARTICIPATION');
    INSERT INTO public.competition_registrations(id, enrollment_id, competition_id, category_id, route_id,
        category_name_snapshot, route_name_snapshot, age_at_registration, accepted_price_bani)
        VALUES (public.test_id(611), public.test_id(311), public.test_id(36), public.test_id(612), public.test_id(613), 'Copii', 'Traseu', 10, 0);
    PERFORM pg_temp.expect(11, 'ERASE ask');
    INSERT INTO public.competition_podium_results(competition_id, category_id, registration_id, place, created_at)
        VALUES (public.test_id(36), public.test_id(612), public.test_id(611), 1, now() - INTERVAL '1 day');
    PERFORM pg_temp.expect(11, kept || '-2 days');

    PERFORM pg_temp.expect(12, 'ERASE');
    UPDATE public.checkout_acceptances SET enrollment_ids = ARRAY[public.test_id(312), public.test_id(304)] WHERE id = public.test_id(512);
    PERFORM pg_temp.expect(12, kept || '10 days');
    UPDATE public.checkout_acceptances SET enrollment_ids = ARRAY[public.test_id(312), public.test_id(999)] WHERE id = public.test_id(512);
    PERFORM pg_temp.expect(12, 'WAIT RECORD_MISSING');
    PERFORM pg_temp.expect(12, 'ERASE', 'CHECKED');
    PERFORM pg_temp.expect(12, 'KEEP DISPUTE', p_dispute => true);
    PERFORM pg_temp.expect(12, 'WAIT RECORD_MISSING', 'UNKNOWN');
    PERFORM pg_temp.expect(12, 'KEEP RECORD_MISSING ' || (public.test_day(-30) + INTERVAL '3 months')::DATE, 'UNKNOWN', p_received => public.test_day(-30));
    PERFORM pg_temp.expect(12, 'ERASE', 'UNKNOWN', p_received => public.test_day(-93));
    PERFORM pg_temp.expect(12, kept || '10 days', 'PARTICIPATION');
    UPDATE public.enrollments SET status = 'ACTIVE' WHERE id = public.test_id(312);
    PERFORM pg_temp.expect(12, 'KEEP ENROLLMENT_ACTIVE');
    PERFORM pg_temp.expect(12, 'KEEP ENROLLMENT_ACTIVE', 'CHECKED');
    UPDATE public.enrollments SET status = 'CANCELLED' WHERE id = public.test_id(312);
    UPDATE public.payments SET status = 'SUCCEEDED', paid_at = now() WHERE id = public.test_id(412);
    PERFORM pg_temp.expect(12, kept || '10 days', 'CHECKED');
    UPDATE public.payments SET method = 'CARD', status = 'FAILED', paid_at = NULL WHERE id = public.test_id(412);
    PERFORM pg_temp.expect(12, 'KEEP CARD_OPEN', 'CHECKED');
END $$;
ROLLBACK;

DO $$
DECLARE
    v_role TEXT;
BEGIN
    FOREACH v_role IN ARRAY ARRAY['anon', 'authenticated', 'service_role'] LOOP
        ASSERT NOT has_table_privilege(v_role, 'private.data_requests', 'SELECT, INSERT, UPDATE, DELETE');
        ASSERT NOT has_function_privilege(v_role, 'private.review_acceptance(uuid,text,date,text[],boolean,date)', 'EXECUTE');
        ASSERT NOT has_function_privilege(v_role, 'private.answer_acceptance_request(bigint,uuid,text,text,date,text[],boolean)', 'EXECUTE');
    END LOOP;
END $$;

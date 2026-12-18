CREATE FUNCTION public.test_cancel(i INT, actor INT, reason TEXT DEFAULT NULL) RETURNS JSONB LANGUAGE plpgsql AS $$
BEGIN
    PERFORM set_config('request.jwt.claim.sub', public.test_id(actor)::TEXT, true);
    RETURN public.cancel_camp_enrollment(public.test_id(200 + i), reason);
END $$;
CREATE FUNCTION public.test_notice(actor INT, notice TEXT) RETURNS BIGINT LANGUAGE sql SECURITY DEFINER AS $$
    SELECT count(*) FROM private.notification_inbox WHERE recipient = public.test_id(actor) AND kind = notice
$$;
CREATE FUNCTION public.test_state(i INT) RETURNS TEXT LANGUAGE sql SECURITY DEFINER AS $$
    SELECT concat_ws(':', e.status, p.status, p.amount_refunded,
        (SELECT coalesce(sum(r.amount), 0) FROM public.payment_refunds r WHERE r.payment_id = p.id))
    FROM public.enrollments e JOIN public.payments p ON p.enrollment_id = e.id WHERE e.id = public.test_id(200 + i)
$$;
GRANT EXECUTE ON FUNCTION public.test_cancel(INT, INT, TEXT), public.test_state(INT), public.test_notice(INT, TEXT) TO authenticated, service_role;

BEGIN;
DO $$
DECLARE i INT; organizer INT; result JSONB; notices BIGINT; change TEXT;
BEGIN
    FOR i IN 1..2 LOOP
        organizer := 3 - i % 2;
        SET LOCAL ROLE authenticated;
        PERFORM public.test_collect(i, 'DEPOSIT');
        SET LOCAL ROLE service_role;
        FOREACH change IN ARRAY ARRAY['amount_refunded = 1000', 'status = ''PARTIAL'', amount_refunded = 1000',
            'status = ''FAILED''', 'status = ''REFUNDED''', 'deposit_paid_at = NULL'] LOOP
            PERFORM public.test_refused(format('UPDATE public.payments SET %s WHERE id = %L', change, public.test_id(300 + i)), '23514');
        END LOOP;
        notices := public.test_notice(1, 'refund');
        PERFORM public.test_refund(i, 1000, false);
        ASSERT public.test_notice(1, 'refund') = notices + 1;
        ASSERT public.test_state(i) = 'CANCELLED:PENDING:1000:1000', public.test_state(i);
        PERFORM public.test_refused(format('SELECT public.test_refund(%s, 2001, true)', i), '22023');
        PERFORM set_config('request.jwt.claim.sub', public.test_id(4)::TEXT, true);
        SET LOCAL ROLE authenticated;
        ASSERT (SELECT collected_amount = 2000 AND balance_amount = 0 AND amount_refunded = 1000
            FROM public.get_admin_payments(now() - INTERVAL '1 day', now() + INTERVAL '1 day') WHERE id = public.test_id(300 + i));
        SET LOCAL ROLE service_role;
        PERFORM public.test_refund(i, 2000, true);
        ASSERT public.test_state(i) = 'CANCELLED:PENDING:3000:3000', public.test_state(i);
        PERFORM public.test_refused(format('SELECT public.test_refund(%s, 1, true)', i), '22023');
        SET LOCAL ROLE authenticated;
        PERFORM public.test_refused(format('SELECT public.test_collect(%s, ''BALANCE'')', i), '23514');
        result := public.test_cancel(i, organizer, 'Tabăra nu se mai ține');
        ASSERT result = '{"changed":false,"refunded":0,"remaining":0}', result::TEXT;
        RESET ROLE;
        ASSERT (SELECT array_agg(metadata->>'refund_kind' ORDER BY metadata->>'refund_kind') = ARRAY['partial', 'total']
            FROM public.audit_logs WHERE action = 'payment.refund' AND target_entity_id = public.test_id(300 + i));
    END LOOP;

    FOR i IN 3..4 LOOP
        organizer := 3 - i % 2;
        SET LOCAL ROLE authenticated;
        PERFORM public.test_collect(i, 'DEPOSIT');
        PERFORM public.test_refused(format('SELECT public.test_cancel(%s, %s, ''Alt organizator'')', i, 5 - organizer), '42501');
        PERFORM public.test_refused(format('SELECT public.test_cancel(%s, 5, ''Alt părinte'')', i), '42501');
        PERFORM public.test_refused(format('SELECT public.test_cancel(%s, %s)', i, organizer), '22023');
        notices := public.test_notice(organizer, 'withdrawal');
        result := public.test_cancel(i, 1);
        ASSERT public.test_notice(organizer, 'withdrawal') = notices + 1;
        ASSERT result = '{"changed":true,"refunded":0,"remaining":3000}', result::TEXT;
        ASSERT public.test_state(i) = 'CANCELLED:PENDING:0:0', public.test_state(i);
        result := public.test_cancel(i, 1);
        ASSERT result = '{"changed":false,"refunded":0,"remaining":3000}', result::TEXT;
        result := public.test_cancel(i, organizer, 'Anulat de organizator');
        ASSERT result = '{"changed":false,"refunded":0,"remaining":3000}', result::TEXT;
        SET LOCAL ROLE service_role;
        PERFORM public.test_refund(i, 2500, false);
        ASSERT public.test_state(i) = 'CANCELLED:PENDING:2500:2500', public.test_state(i);
    END LOOP;

    FOR i IN 5..10 LOOP
        organizer := 3 - i % 2;
        SET LOCAL ROLE authenticated;
        IF i > 6 THEN PERFORM public.test_collect(i, 'DEPOSIT'); END IF;
        IF i > 8 THEN PERFORM public.test_collect(i, 'BALANCE'); END IF;
        result := public.test_cancel(i, organizer, 'Tabăra nu se mai ține');
        ASSERT result = jsonb_build_object('changed', true, 'remaining', 0,
            'refunded', CASE WHEN i > 8 THEN 12000 WHEN i > 6 THEN 3000 ELSE 0 END), result::TEXT;
        ASSERT public.test_state(i) = CASE WHEN i > 8 THEN 'CANCELLED:REFUNDED:12000:12000'
            WHEN i > 6 THEN 'CANCELLED:PENDING:3000:3000' ELSE 'CANCELLED:PENDING:0:0' END, public.test_state(i);
        ASSERT public.test_cancel(i, organizer, 'A doua oară')->>'changed' = 'false';
    END LOOP;

    PERFORM public.test_collect(11, 'DEPOSIT');
    PERFORM public.test_collect(11, 'BALANCE');
    SET LOCAL ROLE service_role;
    PERFORM public.test_refund(11, 2000, false);
    SET LOCAL ROLE authenticated;
    result := public.test_cancel(11, 4, 'Anulat de administrator');
    ASSERT result = '{"changed":true,"refunded":10000,"remaining":0}', result::TEXT;
    ASSERT public.test_state(11) = 'CANCELLED:REFUNDED:12000:12000', public.test_state(11);
    RESET ROLE;
    ASSERT (SELECT count(*) = 1 FROM public.enrollments WHERE kind = 'CAMP' AND status IN ('PENDING', 'ACTIVE'));
    ASSERT (SELECT array_agg(DISTINCT origin ORDER BY origin) = ARRAY['ADMIN', 'ORGANIZER'] FROM public.payment_refunds);
    PERFORM public.test_refused(format('DELETE FROM public.camps WHERE id = %L', public.test_id(21)), '23503');
    PERFORM public.test_refused(format('DELETE FROM public.camps WHERE id = %L', public.test_id(22)), '23503');
END $$;
ROLLBACK;

BEGIN;
UPDATE public.camps SET period_start = current_date - 1;
SET LOCAL ROLE authenticated;
DO $$ BEGIN
    PERFORM public.test_collect(1, 'DEPOSIT');
    PERFORM public.test_refused('SELECT public.test_cancel(1, 1)', '22023');
    ASSERT public.test_cancel(1, 2, 'Vreme rea')->>'refunded' = '3000';
END $$;
ROLLBACK;

BEGIN;
DO $$
DECLARE i INT;
BEGIN
    SET LOCAL ROLE authenticated;
    PERFORM public.test_collect(1, 'DEPOSIT');
    PERFORM public.test_collect(2, 'DEPOSIT');
    PERFORM set_config('request.jwt.claim.sub', public.test_id(1)::TEXT, true);
    ASSERT public.delete_my_account()->>'mode' = 'anonymized';
    SET LOCAL ROLE service_role;
    FOR i IN 1..2 LOOP
        ASSERT public.test_state(i) = 'CANCELLED:PENDING:0:0', public.test_state(i);
        PERFORM public.test_refund(i, 3000, true);
        ASSERT public.test_state(i) = 'CANCELLED:PENDING:3000:3000', public.test_state(i);
    END LOOP;
    ASSERT public.test_state(3) = 'CANCELLED:FAILED:0:0', public.test_state(3);
END $$;
ROLLBACK;

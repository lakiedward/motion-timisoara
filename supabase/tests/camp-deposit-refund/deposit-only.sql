CREATE FUNCTION public.test_cancel(i INT, actor INT, reason TEXT DEFAULT NULL, withdrawn_by TEXT DEFAULT NULL)
RETURNS JSONB LANGUAGE plpgsql AS $$
BEGIN
    PERFORM set_config('request.jwt.claim.sub', public.test_id(actor)::TEXT, true);
    RETURN public.cancel_camp_enrollment(public.test_id(200 + i), reason, withdrawn_by);
END $$;
CREATE FUNCTION public.test_owed(i INT) RETURNS UUID LANGUAGE sql SECURITY DEFINER AS $$
    SELECT id FROM public.payment_refunds WHERE payment_id = public.test_id(300 + i) AND origin <> 'STRIPE'
    ORDER BY created_at DESC, status LIMIT 1
$$;
CREATE FUNCTION public.test_confirm(i INT, actor INT) RETURNS BOOLEAN LANGUAGE plpgsql AS $$
BEGIN
    PERFORM set_config('request.jwt.claim.sub', public.test_id(actor)::TEXT, true);
    RETURN public.confirm_camp_refund(public.test_owed(i));
END $$;
CREATE FUNCTION public.test_retain(i INT, actor INT, amount BIGINT, reason TEXT DEFAULT 'Retragere târzie')
RETURNS BOOLEAN LANGUAGE plpgsql AS $$
BEGIN
    PERFORM set_config('request.jwt.claim.sub', public.test_id(actor)::TEXT, true);
    RETURN public.retain_camp_deposit(public.test_id(200 + i), amount, reason);
END $$;
CREATE FUNCTION public.test_kept(i INT, actor INT) RETURNS TEXT LANGUAGE plpgsql AS $$
BEGIN
    PERFORM set_config('request.jwt.claim.sub', public.test_id(actor)::TEXT, true);
    RETURN (SELECT concat_ws(':', returned_amount, undecided_amount, retained_amount, retained_reason)
        FROM public.get_camp_cancellations() WHERE enrollment_id = public.test_id(200 + i));
END $$;
CREATE FUNCTION public.test_notice(actor INT, notice TEXT) RETURNS BIGINT LANGUAGE sql SECURITY DEFINER AS $$
    SELECT count(*) FROM private.notification_inbox WHERE recipient = public.test_id(actor) AND kind = notice
$$;
CREATE FUNCTION public.test_state(i INT) RETURNS TEXT LANGUAGE sql SECURITY DEFINER AS $$
    SELECT concat_ws(':', e.status, p.status, p.amount_refunded,
        (SELECT coalesce(sum(r.amount), 0) FROM public.payment_refunds r WHERE r.payment_id = p.id AND r.status = 'pending'))
    FROM public.enrollments e JOIN public.payments p ON p.enrollment_id = e.id WHERE e.id = public.test_id(200 + i)
$$;
CREATE FUNCTION public.test_seen(i INT, actor INT) RETURNS TEXT LANGUAGE plpgsql AS $$
BEGIN
    PERFORM set_config('request.jwt.claim.sub', public.test_id(actor)::TEXT, true);
    RETURN (SELECT concat_ws(':', cancelled_by, returned_amount, owed_amount, undecided_amount, organizer_cancelled_at IS NOT NULL)
        FROM public.get_camp_cancellations() WHERE enrollment_id = public.test_id(200 + i));
END $$;
CREATE FUNCTION public.test_history(i INT, actor INT) RETURNS TEXT LANGUAGE plpgsql AS $$
BEGIN
    PERFORM set_config('request.jwt.claim.sub', public.test_id(actor)::TEXT, true);
    RETURN (SELECT string_agg(concat_ws(':', item->>'event', item->>'role', coalesce(item->>'reason', '-'),
            coalesce(item->>'amount', '-'), CASE WHEN item->>'name' IS NULL THEN 'ascuns' ELSE 'nume' END,
            CASE WHEN item->>'at' IS NULL THEN 'fără dată' END), '|')
        FROM public.get_camp_cancellations(), jsonb_array_elements(history) item
        WHERE enrollment_id = public.test_id(200 + i));
END $$;
CREATE FUNCTION public.test_log(i INT) RETURNS TEXT LANGUAGE plpgsql AS $$
BEGIN
    PERFORM set_config('request.jwt.claim.sub', public.test_id(4)::TEXT, true);
    RETURN (SELECT string_agg(concat_ws(':', action, details->>'withdrawn_by', details->>'owed', details->>'undecided',
            details->>'amount', details->>'refund_kind', actor_user_id = public.test_id(4)), '|' ORDER BY action, details->>'amount')
        FROM public.admin_audit_log() WHERE entity_id IN (public.test_id(200 + i), public.test_id(300 + i))
          AND action IN ('enrollment.cancel', 'enrollment.retain', 'payment.refund'));
END $$;

BEGIN;
DO $$
DECLARE i INT; organizer INT; other INT; result JSONB; notices BIGINT; change TEXT;
BEGIN
    FOR i IN 1..2 LOOP
        organizer := 3 - i % 2;
        SET LOCAL ROLE authenticated;
        PERFORM public.test_collect(i, 'DEPOSIT');
        SET LOCAL ROLE service_role;
        PERFORM public.test_refused(format('SELECT public.test_refund(%s, 1000, true)', i), '22023');
        SET LOCAL ROLE authenticated;
        PERFORM public.test_refused(format('SELECT public.test_cancel(%s, 4, ''Fără alegere'')', i), '22023');
        PERFORM public.test_refused(format('SELECT public.test_cancel(%s, 4, ''Greșit'', ''ADMIN'')', i), '22023');
        PERFORM public.test_refused(format('SELECT public.test_cancel(%s, 4, NULL, ''PARTICIPANT'')', i), '22023');
        result := public.test_cancel(i, 4, 'Cerere telefonică', 'PARTICIPANT');
        ASSERT result = '{"changed":true,"owed":0,"undecided":3000}', result::TEXT;
        SET LOCAL ROLE service_role;
        FOREACH change IN ARRAY ARRAY['amount_refunded = 1000', 'status = ''PARTIAL'', amount_refunded = 1000',
            'status = ''FAILED''', 'status = ''REFUNDED''', 'deposit_paid_at = NULL'] LOOP
            PERFORM public.test_refused(format('UPDATE public.payments SET %s WHERE id = %L', change, public.test_id(300 + i)), '23514');
        END LOOP;
        notices := public.test_notice(1, 'refund');
        PERFORM public.test_refund(i, 1000, false);
        ASSERT public.test_notice(1, 'refund') = notices + 1;
        ASSERT public.test_state(i) = 'CANCELLED:PENDING:1000:0', public.test_state(i);
        PERFORM public.test_refused(format('SELECT public.test_refund(%s, 2001, true)', i), '22023');
        PERFORM set_config('request.jwt.claim.sub', public.test_id(4)::TEXT, true);
        SET LOCAL ROLE authenticated;
        ASSERT (SELECT collected_amount = 2000 AND balance_amount = 0 AND amount_refunded = 1000
            FROM public.get_admin_payments(now() - INTERVAL '1 day', now() + INTERVAL '1 day') WHERE id = public.test_id(300 + i));
        ASSERT public.test_seen(i, 4) = 'PARTICIPANT:1000:0:2000:f', public.test_seen(i, 4);
        SET LOCAL ROLE service_role;
        PERFORM public.test_refund(i, 2000, true);
        ASSERT public.test_state(i) = 'CANCELLED:PENDING:3000:0', public.test_state(i);
        PERFORM public.test_refused(format('SELECT public.test_refund(%s, 1, true)', i), '22023');
        SET LOCAL ROLE authenticated;
        PERFORM public.test_refused(format('SELECT public.test_collect(%s, ''BALANCE'')', i), '23514');
        ASSERT public.test_history(i, 4) = 'cancelled:ADMIN:Cerere telefonică:-:nume|refund:ADMIN:Renunțare:1000:nume|refund:ADMIN:Renunțare:2000:nume',
            public.test_history(i, 4);
        ASSERT public.test_history(i, 1) = 'cancelled:ADMIN:Cerere telefonică:-:ascuns|refund:ADMIN:-:1000:ascuns|refund:ADMIN:-:2000:ascuns',
            public.test_history(i, 1);
        ASSERT public.test_log(i) = 'enrollment.cancel:PARTICIPANT:0:3000:t|payment.refund:1000:partial:t|payment.refund:2000:total:t',
            public.test_log(i);
        RESET ROLE;
        ASSERT (SELECT array_agg(metadata->>'refund_kind' ORDER BY metadata->>'refund_kind') = ARRAY['partial', 'total']
            FROM public.audit_logs WHERE action = 'payment.refund' AND target_entity_id = public.test_id(300 + i));
    END LOOP;

    FOR i IN 3..4 LOOP
        organizer := 3 - i % 2;
        other := 5 - organizer;
        SET LOCAL ROLE authenticated;
        PERFORM public.test_collect(i, 'DEPOSIT');
        PERFORM public.test_refused(format('SELECT public.test_cancel(%s, %s, ''Alt organizator'')', i, other), '42501');
        PERFORM public.test_refused(format('SELECT public.test_cancel(%s, 5, ''Alt părinte'')', i), '42501');
        PERFORM public.test_refused(format('SELECT public.test_cancel(%s, %s)', i, organizer), '22023');
        notices := public.test_notice(organizer, 'withdrawal');
        result := public.test_cancel(i, 1, NULL, 'ORGANIZER');
        ASSERT result = '{"changed":true,"owed":0,"undecided":3000}', result::TEXT;
        ASSERT public.test_notice(organizer, 'withdrawal') = notices + 1;
        ASSERT public.test_state(i) = 'CANCELLED:PENDING:0:0', public.test_state(i);
        result := public.test_cancel(i, 1);
        ASSERT result = '{"changed":false,"owed":0,"undecided":3000}', result::TEXT;
        ASSERT public.test_seen(i, 4) = 'PARTICIPANT:0:0:3000:f', public.test_seen(i, 4);
        PERFORM public.test_refused(format('SELECT public.test_cancel(%s, %s)', i, organizer), '22023');
        result := public.test_cancel(i, organizer, 'Anulat de organizator');
        ASSERT result = '{"changed":false,"owed":0,"undecided":3000}', result::TEXT;
        ASSERT public.test_seen(i, 4) = 'PARTICIPANT:0:0:3000:t', public.test_seen(i, 4);
        ASSERT public.test_seen(i, 1) = 'PARTICIPANT:0:0:3000:t' AND public.test_seen(i, organizer) IS NOT NULL;
        ASSERT public.test_history(i, 1) = 'cancelled:PARTICIPANT:-:-:ascuns|organizer_cancelled:ORGANIZER:Anulat de organizator:-:ascuns',
            public.test_history(i, 1);
        ASSERT public.test_seen(i, other) IS NULL AND public.test_seen(i, 5) IS NULL;
        SET LOCAL ROLE service_role;
        PERFORM public.test_refund(i, 2500, false);
        ASSERT public.test_state(i) = 'CANCELLED:PENDING:2500:0', public.test_state(i);
        SET LOCAL ROLE authenticated;
        PERFORM public.test_refused(format('SELECT public.test_retain(%s, 1, 500)', i), '42501');
        PERFORM public.test_refused(format('SELECT public.test_retain(%s, %s, 500)', i, organizer), '42501');
        PERFORM public.test_refused(format('SELECT public.test_retain(%s, 4, 400)', i), '22023');
        PERFORM public.test_refused(format('SELECT public.test_retain(%s, 4, 500, '' '')', i), '22023');
        ASSERT public.test_retain(i, 4, 500) AND NOT public.test_retain(i, 4, 500);
        ASSERT public.test_kept(i, 1) = '2500:0:500:Retragere târzie', public.test_kept(i, 1);
        ASSERT public.test_history(i, 1) LIKE '%|retained:ADMIN:Retragere târzie:500:ascuns', public.test_history(i, 1);
        ASSERT public.test_log(i) LIKE '%enrollment.retain:500%', public.test_log(i);
        SET LOCAL ROLE service_role;
        PERFORM public.test_refund(i, 200, false);
        SET LOCAL ROLE authenticated;
        ASSERT public.test_kept(i, 1) = '2700:0:300:Retragere târzie', public.test_kept(i, 1);
    END LOOP;

    FOR i IN 5..10 LOOP
        organizer := 3 - i % 2;
        other := 5 - organizer;
        SET LOCAL ROLE authenticated;
        IF i > 6 THEN PERFORM public.test_collect(i, 'DEPOSIT'); END IF;
        IF i > 8 THEN PERFORM public.test_collect(i, 'BALANCE'); END IF;
        notices := public.test_notice(1, 'refund');
        result := public.test_cancel(i, organizer, 'Tabăra nu se mai ține');
        ASSERT result = jsonb_build_object('changed', true, 'undecided', 0,
            'owed', CASE WHEN i > 8 THEN 12000 WHEN i > 6 THEN 3000 ELSE 0 END), result::TEXT;
        ASSERT public.test_cancel(i, organizer, 'A doua oară')->>'changed' = 'false';
        ASSERT public.test_notice(1, 'refund') = notices;
        ASSERT public.test_state(i) = CASE WHEN i > 8 THEN 'CANCELLED:SUCCEEDED:0:12000'
            WHEN i > 6 THEN 'CANCELLED:PENDING:0:3000' ELSE 'CANCELLED:PENDING:0:0' END, public.test_state(i);
        CONTINUE WHEN i < 7;
        ASSERT public.test_seen(i, 1) = 'ORGANIZER:0:' || (result->>'owed') || ':0:t', public.test_seen(i, 1);
        PERFORM public.test_refused(format('SELECT public.test_confirm(%s, 1)', i), '42501');
        PERFORM public.test_refused(format('SELECT public.test_confirm(%s, %s)', i, other), '42501');
        SET LOCAL ROLE service_role;
        PERFORM public.test_refused(format('SELECT public.test_refund(%s, 1, true)', i), '22023');
        SET LOCAL ROLE authenticated;
        ASSERT public.test_confirm(i, CASE WHEN i IN (7, 10) THEN 4 ELSE organizer END);
        ASSERT NOT public.test_confirm(i, organizer);
        ASSERT public.test_notice(1, 'refund') = notices + 1;
        ASSERT public.test_state(i) = CASE WHEN i > 8 THEN 'CANCELLED:REFUNDED:12000:0'
            ELSE 'CANCELLED:PENDING:3000:0' END, public.test_state(i);
        change := result->>'owed';
        ASSERT public.test_history(i, organizer) = format(
            'cancelled:ORGANIZER:Tabăra nu se mai ține:-:nume|refund:ORGANIZER:Tabăra nu se mai ține:%s:nume|refund_confirmed:%s:-:%s:nume',
            change, CASE WHEN i IN (7, 10) THEN 'ADMIN' ELSE 'ORGANIZER' END, change), public.test_history(i, organizer);
        ASSERT public.test_log(i) IS NOT DISTINCT FROM CASE WHEN i IN (7, 10) THEN 'payment.refund:' || change || ':total:t' END,
            public.test_log(i);
    END LOOP;

    PERFORM public.test_collect(11, 'DEPOSIT');
    PERFORM public.test_collect(11, 'BALANCE');
    SET LOCAL ROLE service_role;
    PERFORM public.test_refund(11, 2000, false);
    SET LOCAL ROLE authenticated;
    result := public.test_cancel(11, 4, 'Anulat de administrator', 'ORGANIZER');
    ASSERT result = '{"changed":true,"owed":10000,"undecided":0}', result::TEXT;
    ASSERT public.test_confirm(11, 4);
    ASSERT public.test_state(11) = 'CANCELLED:REFUNDED:12000:0', public.test_state(11);
    RESET ROLE;
    ASSERT (SELECT count(*) = 1 FROM public.enrollments WHERE kind = 'CAMP' AND status IN ('PENDING', 'ACTIVE'));
    ASSERT (SELECT array_agg(DISTINCT origin ORDER BY origin) = ARRAY['ADMIN', 'ORGANIZER'] FROM public.payment_refunds);
    PERFORM public.test_refused(format('DELETE FROM public.camps WHERE id = %L', public.test_id(21)), '23503');
    PERFORM public.test_refused(format('DELETE FROM public.camps WHERE id = %L', public.test_id(22)), '23503');
    SET LOCAL ROLE authenticated;
    PERFORM public.test_refused('SELECT count(*) FROM public.camp_cancellations', '42501');
END $$;
ROLLBACK;

BEGIN;
SET LOCAL ROLE authenticated;
DO $$ BEGIN
    PERFORM public.test_collect(3, 'DEPOSIT');
    PERFORM public.test_cancel(3, 1);
    ASSERT public.test_retain(3, 4, 3000);
    ASSERT public.test_kept(3, 4) = '0:0:3000:Retragere târzie', public.test_kept(3, 4);
    ASSERT public.test_cancel(3, 2, 'Tabăra nu se mai ține')->>'undecided' = '3000';
    ASSERT public.test_kept(3, 4) = '0:3000:0', public.test_kept(3, 4);
    ASSERT public.test_kept(3, 1) = '0:3000:0', public.test_kept(3, 1);
    ASSERT public.test_history(3, 4) LIKE '%retained:ADMIN:Retragere târzie:3000:nume%'
        AND public.test_history(3, 4) LIKE '%organizer_cancelled:ORGANIZER:Tabăra nu se mai ține:-:nume%', public.test_history(3, 4);
    ASSERT public.test_retain(3, 4, 3000, 'Cost nerecuperat') AND NOT public.test_retain(3, 4, 3000);
    ASSERT public.test_cancel(3, 2, 'A doua oară')->>'changed' = 'false';
    ASSERT public.test_kept(3, 4) = '0:0:3000:Cost nerecuperat', public.test_kept(3, 4);
    ASSERT public.test_history(3, 4) LIKE '%Retragere târzie:3000%' AND public.test_history(3, 4) LIKE '%Cost nerecuperat:3000%'
        AND public.test_history(3, 4) NOT LIKE '%A doua oară%', public.test_history(3, 4);
END $$;
ROLLBACK;

BEGIN;
UPDATE public.camps SET period_start = current_date - 1;
SET LOCAL ROLE authenticated;
DO $$ BEGIN
    PERFORM public.test_collect(1, 'DEPOSIT');
    PERFORM public.test_refused('SELECT public.test_cancel(1, 1)', '22023');
    ASSERT public.test_cancel(1, 2, 'Vreme rea')->>'owed' = '3000';
    PERFORM public.test_collect(3, 'DEPOSIT');
    PERFORM public.test_collect(4, 'DEPOSIT');
    PERFORM public.test_refused('SELECT public.test_retain(3, 4, 3000)', '22023');
    RESET ROLE;
    UPDATE public.camps SET period_end = current_date - 1;
    SET LOCAL ROLE authenticated;
    PERFORM public.test_refused('SELECT public.test_cancel(3, 2, ''Prea târziu'')', '22023');
    PERFORM public.test_refused('SELECT public.test_cancel(3, 1)', '22023');
    ASSERT public.test_cancel(3, 4, 'Nu a venit', 'PARTICIPANT')->>'undecided' = '3000';
    ASSERT public.test_retain(3, 4, 3000);
    ASSERT public.test_kept(3, 4) = '0:0:3000:Retragere târzie', public.test_kept(3, 4);
    ASSERT public.test_cancel(4, 4, 'Nu s-a ținut', 'ORGANIZER')->>'owed' = '3000';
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
        ASSERT public.test_state(i) = 'CANCELLED:PENDING:3000:0', public.test_state(i);
    END LOOP;
    ASSERT public.test_state(3) = 'CANCELLED:FAILED:0:0', public.test_state(3);
    SET LOCAL ROLE authenticated;
    ASSERT public.test_seen(1, 4) = 'PARTICIPANT:3000:0:0:f' AND public.test_seen(1, 1) IS NULL, public.test_seen(1, 4);
END $$;
ROLLBACK;

BEGIN;
SET LOCAL session_replication_role = replica;
UPDATE public.enrollments SET child_id = NULL, adult_profile_id = public.test_id(1)
    WHERE id IN (public.test_id(205), public.test_id(206));
SET LOCAL session_replication_role = origin;
DO $$
DECLARE i INT;
BEGIN
    SET LOCAL ROLE authenticated;
    FOREACH i IN ARRAY ARRAY[1, 2, 5, 6] LOOP
        PERFORM public.test_collect(i, 'DEPOSIT');
        PERFORM public.test_cancel(i, 4, 'A renunțat Ana', 'PARTICIPANT');
        ASSERT public.test_retain(i, 4, 3000, 'Cost pentru Ana');
    END LOOP;
    PERFORM public.test_cancel(1, 2, 'Vreme rea');
    PERFORM public.test_cancel(5, 2, 'Vreme rea');
    PERFORM public.test_collect(7, 'DEPOSIT');
    PERFORM public.test_cancel(7, 4, 'Cazare închisă', 'ORGANIZER');
    ASSERT public.test_history(1, 4) LIKE 'cancelled:ADMIN:A renunțat Ana:%retained:ADMIN:Cost pentru Ana:3000:%', public.test_history(1, 4);

    PERFORM set_config('request.jwt.claim.sub', public.test_id(1)::TEXT, true);
    ASSERT public.delete_my_account()->>'mode' = 'anonymized';
    FOREACH i IN ARRAY ARRAY[1, 5] LOOP
        ASSERT public.test_history(i, 4) LIKE 'cancelled:ADMIN:-:%' AND public.test_history(i, 4) LIKE '%retained:ADMIN:-:3000:%'
            AND public.test_history(i, 4) LIKE '%Vreme rea%' AND public.test_history(i, 4) NOT LIKE '%Ana%', public.test_history(i, 4);
        ASSERT public.test_kept(i, 4) = '0:3000:0', public.test_kept(i, 4);
    END LOOP;
    FOREACH i IN ARRAY ARRAY[2, 6] LOOP
        ASSERT public.test_history(i, 4) LIKE 'cancelled:ADMIN:-:%', public.test_history(i, 4);
        ASSERT public.test_kept(i, 4) = '0:0:3000:Cost pentru Ana', public.test_kept(i, 4);
        PERFORM public.test_cancel(i, 3, 'Vreme rea');
        ASSERT public.test_history(i, 4) LIKE '%retained:ADMIN:-:3000:%' AND public.test_history(i, 4) NOT LIKE '%Ana%', public.test_history(i, 4);
        ASSERT public.test_kept(i, 4) = '0:3000:0', public.test_kept(i, 4);
    END LOOP;
    ASSERT public.test_history(7, 4) LIKE 'cancelled:ADMIN:Cazare închisă:%', public.test_history(7, 4);
END $$;
ROLLBACK;

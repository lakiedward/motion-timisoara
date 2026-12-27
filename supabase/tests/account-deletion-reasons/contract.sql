BEGIN;
CREATE FUNCTION public.test_kept() RETURNS TEXT LANGUAGE sql AS $$
    SELECT md5(string_agg((to_jsonb(refund) - 'reason' - 'updated_at')::TEXT, ',' ORDER BY id)) FROM public.payment_refunds refund
$$;
DO $$
DECLARE
    scenario RECORD;
    found TEXT;
    kept TEXT := public.test_kept();
    audited BIGINT := (SELECT count(*) FROM public.audit_logs);
    deposits BOOLEAN := to_regclass('public.camp_cancellations') IS NOT NULL;
BEGIN
    IF deposits THEN
        EXECUTE 'INSERT INTO public.camp_cancellations(enrollment_id, cancelled_by, actor_role, reason, organizer_reason,
                retained_amount, retained_reason, retained_at)
            SELECT public.test_id(200 + i), CASE i WHEN 1 THEN ''ORGANIZER'' ELSE ''PARTICIPANT'' END, ''ADMIN'',
                ''Retragere Vlad'', ''Anulat, Măriuca'', 100, CASE i WHEN 1 THEN ''Cazare'' ELSE ''Cazare Vlad'' END, now()
            FROM unnest(ARRAY[1, 4, 15]) i';
    END IF;
    PERFORM public.test_delete(i) FROM generate_series(1, 2) i;
    RESET ROLE;
    FOR scenario IN SELECT * FROM public.test_reasons ORDER BY i LOOP
        SELECT reason INTO found FROM public.payment_refunds WHERE id = public.test_id(400 + scenario.i);
        ASSERT found = CASE WHEN scenario.hit THEN 'Motiv șters odată cu contul.' ELSE scenario.reason END,
            scenario.reason || ' -> ' || found;
    END LOOP;
    ASSERT (SELECT bool_and(deleted_at IS NOT NULL) FROM public.profiles WHERE id IN (public.test_id(1), public.test_id(2)));
    ASSERT kept = public.test_kept(), 'Amounts, dates or states changed';
    ASSERT audited = (SELECT count(*) FROM public.audit_logs);
    IF deposits THEN
        EXECUTE 'SELECT string_agg(concat_ws(''|'', coalesce(reason, ''-''), organizer_reason, retained_reason, retained_amount), ''/''
            ORDER BY array_position(ARRAY[public.test_id(201), public.test_id(204), public.test_id(215)], enrollment_id))
            FROM public.camp_cancellations WHERE retained_at IS NOT NULL' INTO found;
        ASSERT found = 'Motiv șters odată cu contul.|Motiv șters odată cu contul.|Cazare|100'
            || '/Retragere Vlad|Anulat, Măriuca|Cazare Vlad|100'
            || '/-|Motiv șters odată cu contul.|Motiv șters odată cu contul.|100', found;
    END IF;

    PERFORM private.clear_account_names_from_reasons(public.test_id(1), ARRAY[public.test_id(201), public.test_id(203), public.test_id(215)]);
    ASSERT (SELECT reason FROM public.payment_refunds WHERE id = public.test_id(401)) = 'Motiv șters odată cu contul.';
    ASSERT (SELECT reason FROM public.payment_refunds WHERE id = public.test_id(406)) = 'Vreme rea';
    UPDATE public.profiles SET deleted_at = now(), name = 'Cont șters' WHERE id = public.test_id(3);
    ASSERT (SELECT reason FROM public.payment_refunds WHERE id = public.test_id(411)) = 'Vlad s-a retras',
        'The deletion of an organizer changed the reason of another account';
    PERFORM public.begin_payment_refund('PAYMENT', public.test_id(301), 100, 'Vlad, după ștergere', public.test_id(20), false);
    ASSERT EXISTS (SELECT 1 FROM public.payment_refunds WHERE reason = 'Vlad, după ștergere'),
        'A reason written after the deletion cannot be compared';
    ASSERT NOT has_function_privilege('authenticated', 'private.clear_account_names_from_reasons(uuid,uuid[])', 'EXECUTE')
        AND NOT has_function_privilege('authenticated', 'private.reason_without_names(text,text)', 'EXECUTE');
END $$;
ROLLBACK;

BEGIN;
DO $$ BEGIN
    UPDATE public.payments SET status = 'FAILED' WHERE id = public.test_id(302);
    ASSERT public.test_delete(2) = 'deleted';
    RESET ROLE;
    ASSERT (SELECT payment_id IS NULL AND reason = 'Motiv șters odată cu contul.' FROM public.payment_refunds
        WHERE id = public.test_id(410)), 'A name stays after the account is removed';
END $$;
ROLLBACK;

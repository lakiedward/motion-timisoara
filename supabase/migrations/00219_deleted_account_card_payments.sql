DO $guard$
BEGIN
    IF to_regprocedure('private.require_deleted_competition_account()') IS NULL THEN
        RAISE EXCEPTION 'Migrația 00219 se aplică după 00213';
    END IF;
END;
$guard$;

ALTER TABLE public.payments
    ADD COLUMN release_requested_at TIMESTAMPTZ,
    ADD COLUMN release_confirmed_at TIMESTAMPTZ,
    ADD COLUMN refund_required_at TIMESTAMPTZ;
CREATE INDEX payments_release_requested_idx ON public.payments (release_requested_at)
    WHERE release_requested_at IS NOT NULL;
CREATE INDEX payments_refund_required_idx ON public.payments (refund_required_at)
    WHERE refund_required_at IS NOT NULL;

CREATE FUNCTION private.request_payment_release()
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_key TEXT;
BEGIN
    IF NOT EXISTS (SELECT 1 FROM public.payments
        WHERE release_requested_at IS NOT NULL AND status IN ('PENDING', 'FAILED')) THEN
        RETURN;
    END IF;
    SELECT decrypted_secret INTO v_key FROM vault.decrypted_secrets WHERE name = 'service_role_key' LIMIT 1;
    IF v_key IS NULL THEN
        RAISE WARNING 'Card payments of deleted accounts are not closed: service_role_key is missing from Vault.';
        RETURN;
    END IF;
    PERFORM net.http_post(
        url := 'https://ehdzafadshbaaghzdzdo.supabase.co/functions/v1/release-deleted-payments',
        headers := jsonb_build_object('Content-Type', 'application/json', 'Authorization', 'Bearer ' || v_key),
        body := '{}'::JSONB,
        timeout_milliseconds := 60000
    );
EXCEPTION WHEN OTHERS THEN
    RAISE WARNING 'Card payments of deleted accounts could not be sent for closing: %', SQLSTATE;
END;
$$;
REVOKE ALL ON FUNCTION private.request_payment_release() FROM PUBLIC, anon, authenticated;

CREATE FUNCTION public.finish_payment_release(p_gateway_id TEXT)
RETURNS INTEGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_count INTEGER;
BEGIN
    UPDATE public.payments SET status = 'FAILED', release_requested_at = NULL,
            release_confirmed_at = now(), updated_at = now()
        WHERE gateway_txn_id = p_gateway_id AND method = 'CARD'
          AND release_requested_at IS NOT NULL AND status IN ('PENDING', 'FAILED');
    GET DIAGNOSTICS v_count = ROW_COUNT;
    RETURN v_count;
END;
$$;
REVOKE ALL ON FUNCTION public.finish_payment_release(TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.finish_payment_release(TEXT) TO service_role;

DO $migration$
DECLARE
    patch RECORD;
    source TEXT;
BEGIN
    FOR patch IN SELECT * FROM (VALUES
        ('public.delete_my_account()', ARRAY[
            ARRAY['    GET DIAGNOSTICS v_cancelled = ROW_COUNT;', '    GET DIAGNOSTICS v_cancelled = ROW_COUNT;
    PERFORM 1 FROM public.payments
        WHERE enrollment_id = ANY (v_enrollments) AND status IN (''PENDING'', ''FAILED'')
        ORDER BY id FOR UPDATE;
    UPDATE public.payments SET release_requested_at = now()
        WHERE enrollment_id = ANY (v_enrollments) AND method = ''CARD'' AND gateway_txn_id IS NOT NULL
          AND status = ''PENDING'';'],
            ARRAY['    DELETE FROM public.course_ratings WHERE parent_id = v_user;',
'    UPDATE public.payments SET status = ''PENDING''
        WHERE enrollment_id = ANY (v_enrollments) AND release_requested_at IS NOT NULL AND status = ''FAILED'';
    UPDATE public.payments SET release_requested_at = now()
        WHERE enrollment_id = ANY (v_enrollments) AND method = ''CARD'' AND gateway_txn_id IS NOT NULL
          AND status = ''FAILED'';
    UPDATE public.payment_intent_requests request SET params = request.params - ''receipt_email''
        FROM public.payments payment
        WHERE payment.id = request.id AND payment.enrollment_id = ANY (v_enrollments)
          AND request.params ? ''receipt_email'';
    PERFORM private.request_payment_release();

    DELETE FROM public.course_ratings WHERE parent_id = v_user;'],
            ARRAY['    v_retained := ',
'    v_retained := EXISTS (SELECT FROM public.payments
            WHERE enrollment_id = ANY (v_enrollments) AND release_requested_at IS NOT NULL)
        OR ']
        ]),
        ('public.apply_enrollment_payment_result(uuid,text,bigint,text,text,text)', ARRAY[
            ARRAY['    IF v_payment.status NOT IN (''PENDING'', ''FAILED'') OR v_enrollment.status = ''CANCELLED'' THEN',
'    IF v_payment.status IN (''PENDING'', ''FAILED'') AND v_enrollment.status = ''CANCELLED'' AND p_method = ''CARD'' THEN
        UPDATE public.payments SET status = p_result, updated_at = now(),
            paid_at = CASE WHEN p_result = ''SUCCEEDED'' THEN now() ELSE paid_at END,
            refund_required_at = CASE WHEN p_result = ''SUCCEEDED'' THEN now() END,
            release_requested_at = CASE WHEN p_result = ''SUCCEEDED'' THEN NULL ELSE release_requested_at END,
            release_confirmed_at = CASE WHEN p_result = ''SUCCEEDED'' THEN NULL ELSE release_confirmed_at END
            WHERE id = p_payment_id;
        RETURN jsonb_build_object(''changed'', false, ''status'', p_result,
            ''enrollmentId'', v_enrollment.id, ''sessionsAdded'', 0);
    END IF;
    IF v_payment.status NOT IN (''PENDING'', ''FAILED'') OR v_enrollment.status = ''CANCELLED'' THEN']
        ])
    ) patches(signature, changes) LOOP
        source := replace(pg_get_functiondef(patch.signature::regprocedure), chr(13), '');
        FOR i IN 1..array_length(patch.changes, 1) LOOP
            IF array_length(string_to_array(source, replace(patch.changes[i][1], chr(13), '')), 1) IS DISTINCT FROM 2 THEN
                RAISE EXCEPTION 'Funcția % diferă de cea verificată; revizuiește migrația 00219', patch.signature;
            END IF;
            source := replace(source, replace(patch.changes[i][1], chr(13), ''), replace(patch.changes[i][2], chr(13), ''));
        END LOOP;
        EXECUTE source;
    END LOOP;
END;
$migration$;

SELECT cron.schedule('release-deleted-payments', '*/5 * * * *', 'SELECT private.request_payment_release()');

NOTIFY pgrst, 'reload schema';

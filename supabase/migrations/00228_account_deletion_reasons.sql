DO $guard$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_attribute WHERE attrelid = 'public.payments'::REGCLASS
        AND attname = 'deposit_paid_at' AND NOT attisdropped) THEN
        RAISE EXCEPTION 'Migrația 00228 se aplică după 00203';
    END IF;
    IF strpos(pg_get_functiondef('public.settle_payment_refund(uuid,text,text,text)'::REGPROCEDURE),
        'FOR UPDATE OF enrollment') = 0 THEN
        RAISE EXCEPTION 'Migrația 00228 se aplică după 00226';
    END IF;
END;
$guard$;

CREATE FUNCTION private.reason_without_names(p_reason TEXT, p_names TEXT)
RETURNS TEXT
LANGUAGE sql
IMMUTABLE
SET search_path = ''
AS $$
    WITH words AS (
        SELECT source, regexp_split_to_array(
            regexp_replace(lower(normalize(value, NFD)), '[\u0300-\u036f]', '', 'g'), '[^[:alnum:]]+') AS list
        FROM (VALUES ('reason', p_reason), ('names', p_names)) AS input(source, value)
    )
    SELECT CASE WHEN EXISTS (
        SELECT 1 FROM words, unnest(words.list) AS part
        WHERE words.source = 'names' AND char_length(part) >= 3
          AND part = ANY ((SELECT list FROM words WHERE source = 'reason')::TEXT[])
    ) THEN 'Motiv șters odată cu contul.' ELSE p_reason END
$$;
REVOKE ALL ON FUNCTION private.reason_without_names(TEXT, TEXT) FROM PUBLIC, anon, authenticated;

CREATE FUNCTION private.clear_account_names_from_reasons(p_user UUID, p_enrollments UUID[])
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_names TEXT;
BEGIN
    PERFORM 1 FROM public.enrollments WHERE id = ANY (p_enrollments) ORDER BY id FOR UPDATE;
    PERFORM 1 FROM public.payments payment WHERE enrollment_id = ANY (p_enrollments)
        AND EXISTS (SELECT 1 FROM public.payment_refunds WHERE payment_id = payment.id)
        ORDER BY created_at, id FOR UPDATE;
    SELECT concat_ws(' ', (SELECT name FROM public.profiles WHERE id = p_user),
        (SELECT string_agg(name, ' ') FROM public.children WHERE parent_id = p_user AND name <> 'Copil șters')) INTO v_names;

    UPDATE public.payment_refunds refund SET reason = private.reason_without_names(refund.reason, v_names)
        FROM public.payments payment
        WHERE payment.id = refund.payment_id AND payment.enrollment_id = ANY (p_enrollments)
          AND refund.reason <> private.reason_without_names(refund.reason, v_names);
    IF to_regclass('public.camp_cancellations') IS NOT NULL THEN
        EXECUTE 'UPDATE public.camp_cancellations SET
            reason = private.reason_without_names(reason, $2),
            organizer_reason = private.reason_without_names(organizer_reason, $2),
            retained_reason = private.reason_without_names(retained_reason, $2)
            WHERE enrollment_id = ANY ($1)' USING p_enrollments, v_names;
    END IF;
END;
$$;
REVOKE ALL ON FUNCTION private.clear_account_names_from_reasons(UUID, UUID[]) FROM PUBLIC, anon, authenticated;

DO $migration$
DECLARE
    patch RECORD;
    source TEXT;
    anchor TEXT;
BEGIN
    FOR patch IN SELECT * FROM (VALUES
        ('public.delete_my_account()',
            'FROM public.enrollments WHERE child_id = ANY (v_children) OR adult_profile_id = v_user;',
            'FROM public.enrollments WHERE child_id = ANY (v_children) OR adult_profile_id = v_user;
    PERFORM private.clear_account_names_from_reasons(v_user, v_enrollments);'),
        ('public.begin_payment_refund(text,uuid,bigint,text,uuid,boolean)',
            'SELECT * INTO v_payment FROM public.payments WHERE id = p_source_id FOR UPDATE;',
            'PERFORM 1 FROM public.enrollments enrollment JOIN public.payments payment
            ON payment.enrollment_id = enrollment.id
        WHERE payment.id = p_source_id FOR UPDATE OF enrollment;
        SELECT * INTO v_payment FROM public.payments WHERE id = p_source_id FOR UPDATE;'),
        ('public.record_stripe_refund(text,text,text,uuid,bigint,text,text,text)',
            'BEGIN
    FOR v_existing IN',
            'BEGIN
    PERFORM 1 FROM public.enrollments enrollment
        JOIN public.payments payment ON payment.enrollment_id = enrollment.id
        JOIN public.payment_refunds refund ON refund.payment_id = payment.id
        WHERE refund.stripe_refund_id = p_stripe_refund_id OR refund.id = p_refund_row_id
        ORDER BY enrollment.id FOR UPDATE OF enrollment;
    FOR v_existing IN')
    ) patches(signature, old_text, new_text) LOOP
        source := replace(pg_get_functiondef(patch.signature::REGPROCEDURE), chr(13), '');
        anchor := replace(patch.old_text, chr(13), '');
        IF array_length(string_to_array(source, anchor), 1) IS DISTINCT FROM 2 THEN
            RAISE EXCEPTION 'Funcția % diferă de cea verificată; revizuiește migrația 00228', patch.signature;
        END IF;
        EXECUTE replace(source, anchor, replace(patch.new_text, chr(13), ''));
    END LOOP;
END;
$migration$;

NOTIFY pgrst, 'reload schema';

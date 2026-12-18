DO $$ BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_attribute WHERE attrelid = 'public.payments'::regclass
        AND attname = 'deposit_terms_version' AND NOT attisdropped) THEN
        RAISE EXCEPTION 'Aplică întâi 00209: lipsește payments.deposit_terms_version';
    END IF;
END $$;

ALTER TABLE public.checkout_acceptances
    ADD COLUMN deposit_terms_version TEXT CHECK (deposit_terms_version ~ '^[0-9a-f]{64}$');

DO $migration$
DECLARE
    source TEXT := replace(pg_get_functiondef(
        'public.save_enrollment_batch_with_acceptance(uuid,text,uuid,text,jsonb,jsonb,jsonb)'::regprocedure), chr(13), '');
    change TEXT[];
BEGIN
    FOREACH change SLICE 1 IN ARRAY ARRAY[
        ARRAY['    v_ids UUID[];', '    v_ids UUID[];
    v_deposit_terms TEXT;'],
        ARRAY['    INSERT INTO public.checkout_acceptances (', '    SELECT max(payment.deposit_terms_version) INTO v_deposit_terms
      FROM public.payments payment
      WHERE payment.enrollment_id = ANY (v_ids) AND payment.deposit_amount > 0;
    IF v_deposit_terms IS NOT NULL AND v_deposit_terms IS DISTINCT FROM (p_acceptance ->> ''depositTermsVersion'') THEN
        RAISE EXCEPTION ''Citește condițiile avansului și confirmă-le separat.''
            USING ERRCODE = ''23514'', DETAIL = ''DEPOSIT_TERMS_CHANGED'';
    END IF;

    INSERT INTO public.checkout_acceptances ('],
        ARRAY['rules_sha256, rules_text, rules_text_sha256
', 'rules_sha256, rules_text, rules_text_sha256,
        deposit_terms_version
'],
        ARRAY['encode(sha256(convert_to(v_text,''UTF8'')),''hex'')
    );', 'encode(sha256(convert_to(v_text,''UTF8'')),''hex''),
        v_deposit_terms
    );']
    ] LOOP
        IF array_length(string_to_array(source, replace(change[1], chr(13), '')), 1) IS DISTINCT FROM 2 THEN
            RAISE EXCEPTION 'save_enrollment_batch_with_acceptance diferă de 00205; revizuiește migrația 00216';
        END IF;
        source := replace(source, replace(change[1], chr(13), ''), replace(change[2], chr(13), ''));
    END LOOP;
    EXECUTE source;
END;
$migration$;

NOTIFY pgrst, 'reload schema';

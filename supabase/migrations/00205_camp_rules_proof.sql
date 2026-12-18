-- Existing file proofs keep rules_source=FILE and rules_sha256 for the file bytes.
-- The two nullable columns supplement new camp rows only. Never infer a historical text.
ALTER TABLE public.checkout_acceptances
    ADD COLUMN rules_text text,
    ADD COLUMN rules_text_sha256 text CHECK (rules_text_sha256 ~ '^[0-9a-f]{64}$'),
    ADD CONSTRAINT accepted_rules_text_check CHECK (
        (rules_text IS NULL) = (rules_text_sha256 IS NULL)
        AND (rules_text IS NULL OR (kind='CAMP' AND rules_text_sha256=encode(sha256(convert_to(rules_text,'UTF8')),'hex')))
    );

CREATE OR REPLACE FUNCTION public.save_enrollment_batch_with_acceptance(
    p_parent_id UUID,
    p_kind TEXT,
    p_entity_id UUID,
    p_method TEXT,
    p_quotes JSONB,
    p_billing JSONB,
    p_acceptance JSONB
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
DECLARE
    v_result JSONB;
    v_ids UUID[];
    v_text text;
    v_path text;
    v_name text;
BEGIN
    IF p_acceptance IS NULL OR jsonb_typeof(p_acceptance) <> 'object' THEN
        RAISE EXCEPTION 'Lipsește dovada acceptării termenilor.' USING ERRCODE = '22023';
    END IF;

    v_result := public.save_enrollment_batch(p_parent_id, p_kind, p_entity_id, p_method, p_quotes, p_billing);

    -- Recheck after save_enrollment_batch locks the camp. A mismatch rolls back the batch.
    IF p_kind = 'CAMP' THEN
        SELECT nullif(btrim(c.rules, U&'\0009\000A\000B\000C\000D\0020\00A0\1680\2000\2001\2002\2003\2004\2005\2006\2007\2008\2009\200A\2028\2029\202F\205F\3000\FEFF'), ''),
               c.rules_file_storage_path, c.rules_file_name
          INTO v_text, v_path, v_name FROM public.camps c WHERE c.id=p_entity_id FOR SHARE;
        IF NOT FOUND OR v_text IS DISTINCT FROM (p_acceptance ->> 'rulesText')
            OR v_path IS DISTINCT FROM (p_acceptance ->> 'rulesFilePath')
            OR v_name IS DISTINCT FROM (p_acceptance ->> 'rulesFileName')
            OR (p_acceptance ->> 'rulesSource') IS DISTINCT FROM
               (CASE WHEN v_path IS NOT NULL THEN 'FILE' WHEN v_text IS NOT NULL THEN 'TEXT' END)
            OR (v_text IS NOT NULL AND encode(sha256(convert_to(v_text,'UTF8')),'hex') IS DISTINCT FROM
                (CASE WHEN v_path IS NULL THEN p_acceptance ->> 'rulesSha256' ELSE p_acceptance ->> 'rulesTextSha256' END))
        THEN
            RAISE EXCEPTION 'Regulamentul s-a schimbat. Verifică și confirmă din nou.'
              USING ERRCODE='23514', DETAIL='RULES_CHANGED';
        END IF;
    END IF;

    SELECT array_agg(value::uuid ORDER BY ordinality)
      INTO v_ids
      FROM jsonb_array_elements_text(v_result -> 'enrollmentIds') WITH ORDINALITY;

    INSERT INTO public.checkout_acceptances (
        user_id, kind, entity_id, enrollment_ids, payment_method,
        terms_version, terms_sha256, client_terms_version,
        rules_source, rules_file_path, rules_file_name, rules_sha256, rules_text, rules_text_sha256
    ) VALUES (
        p_parent_id, p_kind, p_entity_id, v_ids, p_method,
        p_acceptance ->> 'termsVersion',
        p_acceptance ->> 'termsSha256',
        p_acceptance ->> 'clientTermsVersion',
        p_acceptance ->> 'rulesSource',
        p_acceptance ->> 'rulesFilePath',
        p_acceptance ->> 'rulesFileName',
        p_acceptance ->> 'rulesSha256', v_text, encode(sha256(convert_to(v_text,'UTF8')),'hex')
    );

    RETURN v_result;
END;
$$;
REVOKE ALL ON FUNCTION public.save_enrollment_batch_with_acceptance(UUID, TEXT, UUID, TEXT, JSONB, JSONB, JSONB) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.save_enrollment_batch_with_acceptance(UUID, TEXT, UUID, TEXT, JSONB, JSONB, JSONB) TO service_role;

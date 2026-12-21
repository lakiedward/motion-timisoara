DO $guard$
BEGIN
    IF to_regprocedure('private.require_deleted_competition_account()') IS NULL THEN
        RAISE EXCEPTION 'Migrația 00232 se aplică după 00213';
    END IF;
END;
$guard$;

ALTER TABLE public.checkout_acceptances
    DROP CONSTRAINT checkout_acceptances_kind_check,
    ADD CONSTRAINT checkout_acceptances_kind_check
        CHECK (kind IN ('COURSE', 'CAMP', 'ACTIVITY', 'COMPETITION'));

CREATE FUNCTION public.save_competition_registration_with_acceptance(
    p_parent_id UUID,
    p_competition_id UUID,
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
BEGIN
    IF p_acceptance IS NULL OR jsonb_typeof(p_acceptance) <> 'object' THEN
        RAISE EXCEPTION 'Lipsește dovada acceptării termenilor.' USING ERRCODE = '22023';
    END IF;

    v_result := public.save_competition_registration(p_parent_id, p_competition_id, p_method, p_quotes, p_billing);

    INSERT INTO public.checkout_acceptances (
        user_id, kind, entity_id, enrollment_ids, payment_method,
        terms_version, terms_sha256, client_terms_version
    ) VALUES (
        p_parent_id, 'COMPETITION', p_competition_id,
        ARRAY(SELECT value::UUID FROM jsonb_array_elements_text(v_result -> 'enrollmentIds') WITH ORDINALITY ORDER BY ordinality),
        p_method,
        p_acceptance ->> 'termsVersion',
        p_acceptance ->> 'termsSha256',
        p_acceptance ->> 'clientTermsVersion'
    );

    RETURN v_result;
END;
$$;
REVOKE ALL ON FUNCTION public.save_competition_registration_with_acceptance(UUID, UUID, TEXT, JSONB, JSONB, JSONB) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.save_competition_registration_with_acceptance(UUID, UUID, TEXT, JSONB, JSONB, JSONB) TO service_role;

NOTIFY pgrst, 'reload schema';

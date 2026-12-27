CREATE OR REPLACE FUNCTION pg_temp.correct_reason(
    p_source TEXT, p_row_id UUID, p_field TEXT, p_current TEXT, p_corrected TEXT, p_apply BOOLEAN
)
RETURNS JSONB
LANGUAGE plpgsql
SET search_path = ''
AS $$
DECLARE
    v_key TEXT := CASE p_source WHEN 'payment_refunds' THEN 'id' WHEN 'camp_cancellations' THEN 'enrollment_id' END;
    v_found TEXT;
BEGIN
    IF v_key IS NULL OR p_field IS NULL OR p_apply IS NULL
        OR NOT (p_field = 'reason' OR (p_source = 'camp_cancellations'
            AND p_field IN ('organizer_reason', 'retained_reason', 'reopened_reason'))) THEN
        RAISE EXCEPTION 'Se pot corecta doar motivele din rambursări și anulări. Nu s-a schimbat nimic.';
    END IF;
    IF p_corrected IS NULL OR char_length(btrim(p_corrected)) NOT BETWEEN 3 AND 500 THEN
        RAISE EXCEPTION 'Textul corectat trebuie să aibă între 3 și 500 de caractere. Nu s-a schimbat nimic.';
    END IF;
    EXECUTE format('SELECT %I FROM public.%I WHERE %I = $1 FOR UPDATE', p_field, p_source, v_key)
        INTO v_found USING p_row_id;
    IF v_found IS NULL OR v_found IS DISTINCT FROM p_current THEN
        RAISE EXCEPTION 'Motivul nu există sau s-a schimbat de la verificare. Nu s-a schimbat nimic.';
    END IF;
    IF p_apply THEN
        EXECUTE format('UPDATE public.%I SET %I = $2 WHERE %I = $1', p_source, p_field, v_key)
            USING p_row_id, btrim(p_corrected);
    END IF;
    RETURN jsonb_build_object('applied', p_apply, 'source', p_source, 'row_id', p_row_id, 'field', p_field,
        'reason', btrim(p_corrected));
END;
$$;

SELECT pg_temp.correct_reason('SURSA', 'ID_RAND', 'CAMP_TEXT', 'TEXT_ACTUAL', 'TEXT_CORECTAT', false) AS result;

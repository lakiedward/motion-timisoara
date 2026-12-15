-- Owner decision 2026-12-15: course and activity age ranges go back to 0-99
-- years so organizers can publish adult offers. This reverses the 25-year cap
-- from 00164 and 00165 (both already applied) without editing them.
--
-- 1. The CHECK constraints on courses and activities allow 0-99 on each end.
--    The order constraint (minimum not above maximum) from 00164 stays.
-- 2. save_enrollment_batch keeps the Europe/Bucharest age check from 00165,
--    but a blank maximum means no upper limit again. An explicit organizer
--    minimum or maximum is still enforced under the row locks.
-- Camps (00037, 0-25) and competitions (00071, 0-120) are unchanged.
-- Widening the range cannot invalidate existing rows.

ALTER TABLE public.courses
    DROP CONSTRAINT courses_age_from_range_ck,
    DROP CONSTRAINT courses_age_to_range_ck,
    ADD CONSTRAINT courses_age_from_range_ck CHECK (age_from IS NULL OR age_from BETWEEN 0 AND 99),
    ADD CONSTRAINT courses_age_to_range_ck CHECK (age_to IS NULL OR age_to BETWEEN 0 AND 99);

ALTER TABLE public.activities
    DROP CONSTRAINT activities_age_from_range_ck,
    DROP CONSTRAINT activities_age_to_range_ck,
    ADD CONSTRAINT activities_age_from_range_ck CHECK (age_from IS NULL OR age_from BETWEEN 0 AND 99),
    ADD CONSTRAINT activities_age_to_range_ck CHECK (age_to IS NULL OR age_to BETWEEN 0 AND 99);

-- Replace only the default maximum in the 00165 age check, preserving the
-- locked reads, payment handling and function grants. Stop if it has changed.
DO $migration$
DECLARE
    v_source TEXT := pg_catalog.pg_get_functiondef(
        'public.save_enrollment_batch(uuid,text,uuid,text,jsonb,jsonb)'::REGPROCEDURE);
    v_previous_max TEXT := $previous$v_max INTEGER := LEAST(COALESCE((v_offer->>'age_to')::INTEGER, 25), 25);$previous$;
    v_replacement_max TEXT := $replacement$v_max INTEGER := (v_offer->>'age_to')::INTEGER;$replacement$;
    v_previous_check TEXT := $previous$IF v_age > v_max THEN$previous$;
    v_replacement_check TEXT := $replacement$IF v_max IS NOT NULL AND v_age > v_max THEN$replacement$;
BEGIN
    v_source := replace(v_source, E'\r\n', E'\n');
    IF strpos(v_source, v_previous_max) = 0
        OR (length(v_source) - length(replace(v_source, v_previous_check, ''))) / length(v_previous_check) <> 1 THEN
        RAISE EXCEPTION 'Unexpected save_enrollment_batch age check; reconcile the deployed function before applying 00166';
    END IF;
    EXECUTE replace(replace(v_source, v_previous_max, v_replacement_max), v_previous_check, v_replacement_check);
END;
$migration$;

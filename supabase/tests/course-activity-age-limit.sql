\set ON_ERROR_STOP on
BEGIN;
CREATE TABLE public.courses (id UUID PRIMARY KEY DEFAULT gen_random_uuid(), age_from INTEGER, age_to INTEGER);
CREATE TABLE public.activities (id UUID PRIMARY KEY DEFAULT gen_random_uuid(), age_from INTEGER, age_to INTEGER);

\i /tmp/migrations/00164_course_activity_age_limit.sql
-- Minimal stand-in for the 00165 age check; course-package-checkout.sql runs the real function.
CREATE FUNCTION public.save_enrollment_batch(uuid, text, uuid, text, jsonb, jsonb)
RETURNS void LANGUAGE plpgsql AS $fn$
DECLARE
    v_offer JSONB := '{}';
    v_age INTEGER := 0;
    v_max INTEGER := LEAST(COALESCE((v_offer->>'age_to')::INTEGER, 25), 25);
BEGIN
    IF v_age > v_max THEN
        RAISE EXCEPTION 'too old';
    END IF;
END;
$fn$;
\i /tmp/migrations/00166_course_activity_age_limit_99.sql
DO $$
DECLARE
    v_body text := pg_get_functiondef('public.save_enrollment_batch(uuid,text,uuid,text,jsonb,jsonb)'::regprocedure);
BEGIN
    IF strpos(v_body, '25') > 0 OR strpos(v_body, 'IF v_max IS NOT NULL AND v_age > v_max THEN') = 0 THEN
        RAISE EXCEPTION 'Assertion failed: 00166 must drop the default maximum of 25';
    END IF;
END;
$$;

CREATE FUNCTION pg_temp.refused(p_sql text)
RETURNS boolean LANGUAGE plpgsql AS $$
BEGIN
    EXECUTE p_sql;
    RETURN false;
EXCEPTION WHEN check_violation THEN
    RETURN true;
END;
$$;
CREATE FUNCTION pg_temp.expect(p_ok boolean, p_message text)
RETURNS void LANGUAGE plpgsql AS $$
BEGIN
    IF p_ok IS DISTINCT FROM true THEN RAISE EXCEPTION 'Assertion failed: %', p_message; END IF;
END;
$$;

DO $$
DECLARE
    v_table text;
BEGIN
    FOREACH v_table IN ARRAY ARRAY['courses', 'activities'] LOOP
        PERFORM pg_temp.expect(NOT pg_temp.refused(format('INSERT INTO public.%I (age_from, age_to) VALUES (0, 99)', v_table)), v_table || ': 0-99 accepted');
        PERFORM pg_temp.expect(NOT pg_temp.refused(format('INSERT INTO public.%I (age_from, age_to) VALUES (NULL, NULL)', v_table)), v_table || ': no limits accepted');
        PERFORM pg_temp.expect(NOT pg_temp.refused(format('INSERT INTO public.%I (age_from, age_to) VALUES (6, NULL)', v_table)), v_table || ': only a minimum accepted');
        PERFORM pg_temp.expect(NOT pg_temp.refused(format('INSERT INTO public.%I (age_from, age_to) VALUES (NULL, 12)', v_table)), v_table || ': only a maximum accepted');
        PERFORM pg_temp.expect(NOT pg_temp.refused(format('INSERT INTO public.%I (age_from, age_to) VALUES (10, 10)', v_table)), v_table || ': equal ends accepted');
        PERFORM pg_temp.expect(pg_temp.refused(format('INSERT INTO public.%I (age_from, age_to) VALUES (6, 100)', v_table)), v_table || ': maximum 100 refused');
        PERFORM pg_temp.expect(pg_temp.refused(format('INSERT INTO public.%I (age_from, age_to) VALUES (100, NULL)', v_table)), v_table || ': minimum 100 refused');
        PERFORM pg_temp.expect(NOT pg_temp.refused(format('INSERT INTO public.%I (age_from, age_to) VALUES (18, 40)', v_table)), v_table || ': adult range 18-40 accepted');
        PERFORM pg_temp.expect(pg_temp.refused(format('INSERT INTO public.%I (age_from, age_to) VALUES (-1, 10)', v_table)), v_table || ': negative refused');
        PERFORM pg_temp.expect(pg_temp.refused(format('INSERT INTO public.%I (age_from, age_to) VALUES (12, 8)', v_table)), v_table || ': reversed range refused');
        PERFORM pg_temp.expect(pg_temp.refused(format('UPDATE public.%I SET age_to = 120 WHERE age_from = 0', v_table)), v_table || ': update to 120 refused');
    END LOOP;
END;
$$;

ROLLBACK;
\echo 'course and activity age limit: all assertions passed'

\set ON_ERROR_STOP on
BEGIN;
CREATE TABLE public.courses (id UUID PRIMARY KEY DEFAULT gen_random_uuid(), age_from INTEGER, age_to INTEGER);
CREATE TABLE public.activities (id UUID PRIMARY KEY DEFAULT gen_random_uuid(), age_from INTEGER, age_to INTEGER);

\i /tmp/migrations/00164_course_activity_age_limit.sql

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
        PERFORM pg_temp.expect(NOT pg_temp.refused(format('INSERT INTO public.%I (age_from, age_to) VALUES (0, 25)', v_table)), v_table || ': 0-25 accepted');
        PERFORM pg_temp.expect(NOT pg_temp.refused(format('INSERT INTO public.%I (age_from, age_to) VALUES (NULL, NULL)', v_table)), v_table || ': no limits accepted');
        PERFORM pg_temp.expect(NOT pg_temp.refused(format('INSERT INTO public.%I (age_from, age_to) VALUES (6, NULL)', v_table)), v_table || ': only a minimum accepted');
        PERFORM pg_temp.expect(NOT pg_temp.refused(format('INSERT INTO public.%I (age_from, age_to) VALUES (NULL, 12)', v_table)), v_table || ': only a maximum accepted');
        PERFORM pg_temp.expect(NOT pg_temp.refused(format('INSERT INTO public.%I (age_from, age_to) VALUES (10, 10)', v_table)), v_table || ': equal ends accepted');
        PERFORM pg_temp.expect(pg_temp.refused(format('INSERT INTO public.%I (age_from, age_to) VALUES (6, 26)', v_table)), v_table || ': maximum 26 refused');
        PERFORM pg_temp.expect(pg_temp.refused(format('INSERT INTO public.%I (age_from, age_to) VALUES (26, NULL)', v_table)), v_table || ': minimum 26 refused');
        PERFORM pg_temp.expect(pg_temp.refused(format('INSERT INTO public.%I (age_from, age_to) VALUES (NULL, 99)', v_table)), v_table || ': old maximum 99 refused');
        PERFORM pg_temp.expect(pg_temp.refused(format('INSERT INTO public.%I (age_from, age_to) VALUES (-1, 10)', v_table)), v_table || ': negative refused');
        PERFORM pg_temp.expect(pg_temp.refused(format('INSERT INTO public.%I (age_from, age_to) VALUES (12, 8)', v_table)), v_table || ': reversed range refused');
        PERFORM pg_temp.expect(pg_temp.refused(format('UPDATE public.%I SET age_to = 30 WHERE age_from = 0', v_table)), v_table || ': update to 30 refused');
    END LOOP;
END;
$$;

ROLLBACK;
\echo 'course and activity age limit: all assertions passed'

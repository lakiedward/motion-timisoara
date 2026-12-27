\set ON_ERROR_STOP on
SET client_min_messages = warning;
CREATE EXTENSION IF NOT EXISTS dblink;
CREATE SCHEMA IF NOT EXISTS private;
CREATE TABLE public.courses (id UUID PRIMARY KEY DEFAULT gen_random_uuid(), name TEXT, capacity INTEGER);
CREATE TABLE public.activities (id UUID PRIMARY KEY DEFAULT gen_random_uuid(), name TEXT, capacity INTEGER);
CREATE TABLE public.camps (id UUID PRIMARY KEY DEFAULT gen_random_uuid(), name TEXT, capacity INTEGER);
CREATE TABLE public.enrollments (kind TEXT, entity_id UUID, status TEXT);
CREATE FUNCTION public.pot_administra_curs(UUID) RETURNS BOOLEAN LANGUAGE sql AS $$ SELECT current_setting('test.owner', true) IS DISTINCT FROM 'no' $$;
CREATE FUNCTION public.pot_administra_activitate(UUID) RETURNS BOOLEAN LANGUAGE sql AS $$ SELECT current_setting('test.owner', true) IS DISTINCT FROM 'no' $$;
CREATE FUNCTION public.pot_administra_tabara(UUID) RETURNS BOOLEAN LANGUAGE sql AS $$ SELECT current_setting('test.owner', true) IS DISTINCT FROM 'no' $$;
\i /tmp/migrations/00222_offer_capacity.sql

CREATE FUNCTION public.refusal(p_sql TEXT) RETURNS TEXT LANGUAGE plpgsql AS $$
BEGIN
    EXECUTE p_sql;
    RETURN NULL;
EXCEPTION WHEN check_violation OR invalid_parameter_value OR insufficient_privilege THEN
    RETURN SQLERRM;
END;
$$;
CREATE FUNCTION public.refusal_data(p_sql TEXT) RETURNS TEXT LANGUAGE plpgsql AS $$
DECLARE
    v_detail TEXT; v_hint TEXT;
BEGIN
    EXECUTE p_sql;
    RETURN NULL;
EXCEPTION WHEN check_violation THEN
    GET STACKED DIAGNOSTICS v_detail = PG_EXCEPTION_DETAIL, v_hint = PG_EXCEPTION_HINT;
    RETURN v_hint || ' ' || v_detail;
END;
$$;
CREATE FUNCTION public.enroll(p_kind TEXT, p_id UUID, p_count INTEGER, p_status TEXT) RETURNS VOID LANGUAGE sql AS $$
    INSERT INTO public.enrollments SELECT p_kind, p_id, p_status FROM generate_series(1, p_count);
$$;

DO $$
DECLARE
    v_kind TEXT; v_table TEXT; v_id UUID; v_text TEXT; v_seats JSONB;
BEGIN
    FOREACH v_kind IN ARRAY ARRAY['COURSE', 'ACTIVITY', 'CAMP'] LOOP
        v_table := CASE v_kind WHEN 'COURSE' THEN 'courses' WHEN 'ACTIVITY' THEN 'activities' ELSE 'camps' END;
        EXECUTE format('INSERT INTO public.%I (capacity) VALUES (10) RETURNING id', v_table) INTO v_id;
        PERFORM public.enroll(v_kind, v_id, 1, 'ACTIVE');
        PERFORM public.enroll(v_kind, v_id, 9, 'CANCELLED');
        PERFORM public.enroll('COMPETITION', v_id, 9, 'ACTIVE');
        v_text := public.refusal(format('UPDATE public.%I SET capacity = 0 WHERE id = %L', v_table, v_id));
        ASSERT v_text LIKE 'Este deja 1 înscris,%', v_text;
        PERFORM public.enroll(v_kind, v_id, 3, 'PENDING');
        v_text := public.refusal(format('UPDATE public.%I SET capacity = 3 WHERE id = %L', v_table, v_id));
        ASSERT v_text = 'Sunt deja 4 înscriși, cu tot cu plățile în așteptare. Numărul total de locuri nu poate fi mai mic de 4.', v_text;
        v_text := public.refusal_data(format('UPDATE public.%I SET capacity = 3 WHERE id = %L', v_table, v_id));
        ASSERT v_text = 'capacity_below_enrolled {"enrolled": 4}', v_text;
        ASSERT public.refusal(format('UPDATE public.%I SET capacity = 4 WHERE id = %L', v_table, v_id)) IS NULL, 'exact';
        ASSERT public.refusal(format('UPDATE public.%I SET capacity = NULL WHERE id = %L', v_table, v_id)) IS NULL, 'unlimited';
        ASSERT public.refusal(format('SELECT public.check_offer_capacity(%L, %L, 3)', v_kind, v_id)) LIKE 'Sunt deja 4 %', 'preview';
        ASSERT public.check_offer_capacity(v_kind, v_id, 4) = 4, 'preview count';

        v_seats := public.set_offer_free_spots(v_kind, v_id, 5);
        ASSERT v_seats = '{"enrolled": 4, "freeSpots": 5, "capacity": 9}', v_seats::TEXT;
        EXECUTE format('SELECT capacity::TEXT FROM public.%I WHERE id = $1', v_table) INTO v_text USING v_id;
        ASSERT v_text = '9', 'stored';
        ASSERT public.set_offer_free_spots(v_kind, v_id, 0)->>'capacity' = '4', 'full';
        ASSERT public.refusal(format('SELECT public.set_offer_free_spots(%L, %L, -1)', v_kind, v_id)) IS NOT NULL, 'negative';
        ASSERT public.refusal(format('SELECT public.set_offer_free_spots(%L, %L, NULL)', v_kind, v_id)) IS NOT NULL, 'null';
        ASSERT public.refusal(format('SELECT public.set_offer_free_spots(%L, %L, 9997)', v_kind, v_id)) LIKE '%Acum ar fi 10001.', 'too many';

        PERFORM public.enroll(v_kind, v_id, 16, 'ACTIVE');
        v_text := public.refusal(format('UPDATE public.%I SET capacity = 5 WHERE id = %L', v_table, v_id));
        ASSERT v_text LIKE 'Sunt deja 20 de înscriși,%', v_text;
        ASSERT public.refusal(format('UPDATE public.%I SET name = ''x'', capacity = 4 WHERE id = %L', v_table, v_id)) IS NULL, 'unchanged total';

        PERFORM set_config('test.owner', 'no', true);
        ASSERT public.refusal(format('SELECT public.set_offer_free_spots(%L, %L, 5)', v_kind, v_id)) LIKE 'Oferta nu există%', 'stranger';
        ASSERT public.refusal(format('SELECT public.check_offer_capacity(%L, %L, 5)', v_kind, v_id)) LIKE 'Oferta nu există%', 'stranger preview';
        PERFORM set_config('test.owner', '', true);

        EXECUTE format('INSERT INTO public.%I DEFAULT VALUES RETURNING id', v_table) INTO v_id;
        ASSERT public.refusal(format('SELECT public.set_offer_free_spots(%L, %L, 0)', v_kind, v_id)) LIKE '%Acum ar fi 0.', 'zero total';
        RAISE WARNING '% OK', v_kind;
    END LOOP;
    ASSERT public.refusal(format('SELECT public.set_offer_free_spots(''COMPETITION'', %L, 5)', v_id)) LIKE 'Oferta nu există%', 'competition';
    ASSERT NOT has_function_privilege('anon', 'public.set_offer_free_spots(text,uuid,integer)', 'EXECUTE')
        AND NOT has_function_privilege('anon', 'public.check_offer_capacity(text,uuid,integer)', 'EXECUTE')
        AND has_function_privilege('authenticated', 'public.set_offer_free_spots(text,uuid,integer)', 'EXECUTE')
        AND has_function_privilege('authenticated', 'public.check_offer_capacity(text,uuid,integer)', 'EXECUTE'), 'grants';
END;
$$;

INSERT INTO public.courses (id, capacity) VALUES ('00000000-0000-0000-0000-000000000001', 10);
SELECT public.enroll('COURSE', '00000000-0000-0000-0000-000000000001', 4, 'ACTIVE');
SELECT dblink_connect(c, 'dbname=' || current_database() || ' user=' || current_user) FROM unnest(ARRAY['enrolling', 'organizer']) c;

CREATE FUNCTION public.race(p_sql TEXT) RETURNS TEXT LANGUAGE plpgsql AS $$
DECLARE
    v_result TEXT;
BEGIN
    PERFORM dblink_exec('enrolling', 'BEGIN');
    PERFORM * FROM dblink('enrolling', 'SELECT 1 FROM public.courses WHERE id = ''00000000-0000-0000-0000-000000000001'' FOR UPDATE') AS t(x INTEGER);
    PERFORM dblink_exec('enrolling', 'INSERT INTO public.enrollments VALUES (''COURSE'', ''00000000-0000-0000-0000-000000000001'', ''PENDING'')');
    PERFORM dblink_send_query('organizer', p_sql);
    PERFORM pg_sleep(0.5);
    ASSERT dblink_is_busy('organizer') = 1, 'the organizer must wait for the enrollment';
    PERFORM dblink_exec('enrolling', 'COMMIT');
    SELECT r INTO v_result FROM dblink_get_result('organizer') AS t(r TEXT);
    PERFORM * FROM dblink_get_result('organizer') AS t(r TEXT);
    RETURN v_result;
END;
$$;
DO $$
DECLARE
    v_text TEXT;
BEGIN
    v_text := public.race('SELECT public.set_offer_free_spots(''COURSE'', ''00000000-0000-0000-0000-000000000001'', 3)::TEXT');
    ASSERT v_text::JSONB = '{"enrolled": 5, "freeSpots": 3, "capacity": 8}', v_text;
    v_text := public.race('SELECT public.refusal(''UPDATE public.courses SET capacity = 5 WHERE id = ''''00000000-0000-0000-0000-000000000001'''''')');
    ASSERT v_text LIKE 'Sunt deja 6 înscriși,%', coalesce(v_text, 'accepted');
    RAISE WARNING 'races OK';
END;
$$;

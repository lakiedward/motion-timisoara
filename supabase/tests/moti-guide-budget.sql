\set ON_ERROR_STOP on
\set migration `cat /tmp/migrations/00161_moti_guide_budget.sql`
DO $$
BEGIN
    IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'anon') THEN CREATE ROLE anon NOLOGIN; END IF;
    IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'authenticated') THEN CREATE ROLE authenticated NOLOGIN; END IF;
    IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'service_role') THEN CREATE ROLE service_role NOLOGIN BYPASSRLS; END IF;
END;
$$;
GRANT USAGE ON SCHEMA public TO anon, authenticated, service_role;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON TABLES TO anon, authenticated, service_role;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON FUNCTIONS TO anon, authenticated, service_role;

CREATE SCHEMA IF NOT EXISTS auth;
CREATE TABLE IF NOT EXISTS auth.users (id UUID PRIMARY KEY);

:migration

INSERT INTO auth.users(id)
SELECT ('00000000-0000-0000-0000-' || lpad(n::text, 12, '0'))::uuid
FROM generate_series(1, 200) AS n;

CREATE FUNCTION pg_temp.user_n(n INTEGER) RETURNS UUID LANGUAGE sql AS $$
    SELECT ('00000000-0000-0000-0000-' || lpad(n::text, 12, '0'))::uuid
$$;

CREATE FUNCTION pg_temp.month_now() RETURNS DATE LANGUAGE sql AS $$
    SELECT date_trunc('month', clock_timestamp() AT TIME ZONE 'Europe/Bucharest')::date
$$;

DO $$
DECLARE
    v_role TEXT;
    v_object TEXT;
BEGIN
    FOREACH v_role IN ARRAY ARRAY['anon', 'authenticated'] LOOP
        FOREACH v_object IN ARRAY ARRAY['public.moti_budget_months', 'public.moti_rate_limits'] LOOP
            IF has_table_privilege(v_role, v_object, 'SELECT')
                OR has_table_privilege(v_role, v_object, 'INSERT')
                OR has_table_privilege(v_role, v_object, 'UPDATE')
                OR has_table_privilege(v_role, v_object, 'DELETE') THEN
                RAISE EXCEPTION '% must not access %', v_role, v_object;
            END IF;
        END LOOP;
        IF has_function_privilege(v_role, 'public.moti_reserve(uuid, bigint)', 'EXECUTE')
            OR has_function_privilege(v_role, 'public.moti_settle(date, bigint, bigint)', 'EXECUTE') THEN
            RAISE EXCEPTION '% must not execute the Moti budget functions', v_role;
        END IF;
    END LOOP;
    IF NOT has_function_privilege('service_role', 'public.moti_reserve(uuid, bigint)', 'EXECUTE')
        OR NOT has_function_privilege('service_role', 'public.moti_settle(date, bigint, bigint)', 'EXECUTE') THEN
        RAISE EXCEPTION 'service_role must execute the Moti budget functions';
    END IF;
    IF NOT (SELECT relrowsecurity FROM pg_class WHERE oid = 'public.moti_budget_months'::regclass)
        OR NOT (SELECT relrowsecurity FROM pg_class WHERE oid = 'public.moti_rate_limits'::regclass) THEN
        RAISE EXCEPTION 'RLS must be enabled on the Moti tables';
    END IF;
END;
$$;

DO $$
BEGIN
    BEGIN
        PERFORM public.moti_reserve(pg_temp.user_n(1), 0);
        RAISE EXCEPTION 'zero reservation accepted';
    EXCEPTION WHEN invalid_parameter_value THEN NULL;
    END;
    BEGIN
        PERFORM public.moti_reserve(pg_temp.user_n(1), 100001);
        RAISE EXCEPTION 'reservation above 0.10 USD accepted';
    EXCEPTION WHEN invalid_parameter_value THEN NULL;
    END;
    BEGIN
        PERFORM public.moti_settle(pg_temp.month_now(), 100, -1);
        RAISE EXCEPTION 'negative settlement accepted';
    EXCEPTION WHEN invalid_parameter_value THEN NULL;
    END;
    BEGIN
        INSERT INTO public.moti_budget_months(month, cap_micro_usd) VALUES (DATE '2026-01-01', 5000001);
        RAISE EXCEPTION 'cap above 5 USD accepted';
    EXCEPTION WHEN check_violation THEN NULL;
    END;
END;
$$;

DO $$
DECLARE
    v_attempt INTEGER;
    v_user UUID;
    v_minute_before TIMESTAMPTZ;
    v_results TEXT[];
    v_done BOOLEAN := false;
BEGIN
    FOR v_attempt IN 1..3 LOOP
        v_user := pg_temp.user_n(10 + v_attempt);
        v_minute_before := date_trunc('minute', clock_timestamp());
        v_results := ARRAY[
            public.moti_reserve(v_user, 1000) ->> 'status',
            public.moti_reserve(v_user, 1000) ->> 'status',
            public.moti_reserve(v_user, 1000) ->> 'status',
            public.moti_reserve(v_user, 1000) ->> 'status'
        ];
        IF date_trunc('minute', clock_timestamp()) = v_minute_before THEN
            IF v_results <> ARRAY['ok', 'ok', 'ok', 'rate_limited'] THEN
                RAISE EXCEPTION 'per-minute limit: got %', v_results;
            END IF;
            v_done := true;
            EXIT;
        END IF;
    END LOOP;
    IF NOT v_done THEN RAISE EXCEPTION 'per-minute limit not checked: minute changed three times'; END IF;
END;
$$;

DO $$
DECLARE
    v_user UUID := pg_temp.user_n(20);
BEGIN
    INSERT INTO public.moti_rate_limits(user_id, day, day_count, minute_start, minute_count)
    VALUES (v_user, (clock_timestamp() AT TIME ZONE 'Europe/Bucharest')::date, 20, date_trunc('minute', clock_timestamp()) - interval '5 minutes', 0);
    IF public.moti_reserve(v_user, 1000) ->> 'status' <> 'rate_limited' THEN
        RAISE EXCEPTION 'per-day limit of 20 not enforced';
    END IF;
    UPDATE public.moti_rate_limits SET day = day - 1 WHERE user_id = v_user;
    IF public.moti_reserve(v_user, 1000) ->> 'status' <> 'ok' THEN
        RAISE EXCEPTION 'a new day must reset the daily counter';
    END IF;
    IF (SELECT day_count FROM public.moti_rate_limits WHERE user_id = v_user) <> 1 THEN
        RAISE EXCEPTION 'daily counter not restarted at 1';
    END IF;
END;
$$;

DO $$
DECLARE
    v_user UUID := pg_temp.user_n(30);
    v_month DATE := pg_temp.month_now();
    v_result JSONB;
    v_used BIGINT;
BEGIN
    UPDATE public.moti_budget_months SET used_micro_usd = 0, alert_80_at = NULL, cap_micro_usd = 100000 WHERE month = v_month;

    v_result := public.moti_reserve(v_user, 79000);
    IF v_result ->> 'status' <> 'ok' OR (v_result ->> 'alert')::boolean THEN
        RAISE EXCEPTION 'below 80%% must not alert: %', v_result;
    END IF;
    v_result := public.moti_reserve(pg_temp.user_n(31), 1000);
    IF NOT (v_result ->> 'alert')::boolean THEN
        RAISE EXCEPTION 'reaching 80%% must alert: %', v_result;
    END IF;
    v_result := public.moti_reserve(pg_temp.user_n(32), 1000);
    IF (v_result ->> 'alert')::boolean THEN
        RAISE EXCEPTION 'the 80%% alert must fire once per month';
    END IF;
    IF (SELECT alert_80_at FROM public.moti_budget_months WHERE month = v_month) IS NULL THEN
        RAISE EXCEPTION 'alert_80_at not recorded';
    END IF;

    v_result := public.moti_reserve(pg_temp.user_n(33), 19001);
    IF v_result ->> 'status' <> 'budget' THEN
        RAISE EXCEPTION 'a reservation past the cap must be refused: %', v_result;
    END IF;
    IF EXISTS (SELECT FROM public.moti_rate_limits WHERE user_id = pg_temp.user_n(33) AND day_count > 0) THEN
        RAISE EXCEPTION 'a refused budget must not use the rate slot';
    END IF;
    v_result := public.moti_reserve(pg_temp.user_n(34), 19000);
    IF v_result ->> 'status' <> 'ok' OR (v_result ->> 'usedMicroUsd')::bigint <> 100000 THEN
        RAISE EXCEPTION 'a reservation that exactly reaches the cap must pass: %', v_result;
    END IF;

    PERFORM public.moti_settle(v_month, 19000, 250);
    SELECT used_micro_usd INTO v_used FROM public.moti_budget_months WHERE month = v_month;
    IF v_used <> 81250 THEN
        RAISE EXCEPTION 'settlement must replace the reservation with the real cost, got %', v_used;
    END IF;
    PERFORM public.moti_settle(v_month, 1000, 0);
    SELECT used_micro_usd INTO v_used FROM public.moti_budget_months WHERE month = v_month;
    IF v_used <> 80250 THEN
        RAISE EXCEPTION 'a released reservation must free its amount, got %', v_used;
    END IF;
END;
$$;

DO $$
BEGIN
    INSERT INTO public.moti_rate_limits(user_id, day, minute_start)
    VALUES (pg_temp.user_n(40), (clock_timestamp() AT TIME ZONE 'Europe/Bucharest')::date - 3, clock_timestamp() - interval '3 days');
    PERFORM public.moti_reserve(pg_temp.user_n(41), 1);
    IF EXISTS (SELECT FROM public.moti_rate_limits WHERE user_id = pg_temp.user_n(40)) THEN
        RAISE EXCEPTION 'rate rows older than yesterday must be removed';
    END IF;
    DELETE FROM auth.users WHERE id = pg_temp.user_n(41);
    IF EXISTS (SELECT FROM public.moti_rate_limits WHERE user_id = pg_temp.user_n(41)) THEN
        RAISE EXCEPTION 'rate rows must go with the account';
    END IF;
END;
$$;

UPDATE public.moti_budget_months
SET used_micro_usd = 0, requests = 0, alert_80_at = NULL, cap_micro_usd = 1000000
WHERE month = date_trunc('month', clock_timestamp() AT TIME ZONE 'Europe/Bucharest')::date;
DELETE FROM public.moti_rate_limits;

SELECT 'moti budget unit checks passed' AS result;

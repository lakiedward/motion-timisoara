\set ON_ERROR_STOP on
\set migration161 `cat /tmp/migrations/00161_moti_guide_budget.sql`
\set migration162 `cat /tmp/migrations/00162_moti_unconfirmed_calls.sql`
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

:migration161
:migration162

INSERT INTO auth.users(id)
SELECT ('00000000-0000-0000-0000-' || lpad(n::text, 12, '0'))::uuid
FROM generate_series(1, 300) AS n;

CREATE FUNCTION pg_temp.user_n(n INTEGER) RETURNS UUID LANGUAGE sql AS $$
    SELECT ('00000000-0000-0000-0000-' || lpad(n::text, 12, '0'))::uuid
$$;

CREATE FUNCTION pg_temp.month_now() RETURNS DATE LANGUAGE sql AS $$
    SELECT date_trunc('month', clock_timestamp() AT TIME ZONE 'Europe/Bucharest')::date
$$;

CREATE FUNCTION pg_temp.used() RETURNS BIGINT LANGUAGE sql AS $$
    SELECT used_micro_usd FROM public.moti_budget_months WHERE month = pg_temp.month_now()
$$;

UPDATE public.moti_pilot SET active = false;

DO $$
DECLARE
    v_role TEXT;
BEGIN
    FOREACH v_role IN ARRAY ARRAY['anon', 'authenticated'] LOOP
        IF has_table_privilege(v_role, 'public.moti_calls', 'SELECT')
            OR has_table_privilege(v_role, 'public.moti_calls', 'INSERT')
            OR has_table_privilege(v_role, 'public.moti_calls', 'UPDATE')
            OR has_table_privilege(v_role, 'public.moti_calls', 'DELETE')
            OR has_function_privilege(v_role, 'public.moti_reserve(uuid, bigint)', 'EXECUTE')
            OR has_function_privilege(v_role, 'public.moti_settle(uuid, bigint)', 'EXECUTE')
            OR has_function_privilege(v_role, 'public.moti_keep_call(uuid)', 'EXECUTE')
            OR has_function_privilege(v_role, 'public.moti_reconcile_call(uuid, bigint)', 'EXECUTE') THEN
            RAISE EXCEPTION '% must not reach moti_calls or its functions', v_role;
        END IF;
    END LOOP;
    IF NOT has_function_privilege('service_role', 'public.moti_settle(uuid, bigint)', 'EXECUTE')
        OR NOT has_function_privilege('service_role', 'public.moti_keep_call(uuid)', 'EXECUTE')
        OR NOT has_function_privilege('service_role', 'public.moti_reconcile_call(uuid, bigint)', 'EXECUTE') THEN
        RAISE EXCEPTION 'service_role must execute the call functions';
    END IF;
    IF NOT (SELECT relrowsecurity FROM pg_class WHERE oid = 'public.moti_calls'::regclass) THEN
        RAISE EXCEPTION 'RLS must be enabled on moti_calls';
    END IF;
    IF to_regprocedure('public.moti_settle(date, bigint, bigint)') IS NOT NULL THEN
        RAISE EXCEPTION 'the month-based settlement must be gone';
    END IF;
END;
$$;

DO $$
DECLARE
    v_first JSONB;
    v_call UUID;
BEGIN
    v_first := public.moti_reserve(pg_temp.user_n(1), 1000);
    IF v_first ->> 'status' <> 'ok' OR v_first ->> 'callId' IS NULL THEN
        RAISE EXCEPTION 'a reservation must return a call id: %', v_first;
    END IF;
    v_call := (v_first ->> 'callId')::uuid;
    IF (SELECT state FROM public.moti_calls WHERE id = v_call) <> 'pending' THEN
        RAISE EXCEPTION 'the call must be written as pending with its reservation';
    END IF;
    IF public.moti_reserve(pg_temp.user_n(2), 1000) ->> 'status' <> 'busy' THEN
        RAISE EXCEPTION 'a second call while one is pending must be refused as busy';
    END IF;
    IF EXISTS (SELECT FROM public.moti_rate_limits WHERE user_id = pg_temp.user_n(2) AND day_count > 0) THEN
        RAISE EXCEPTION 'a busy refusal must not use the rate slot';
    END IF;
    IF pg_temp.used() <> 1000 THEN
        RAISE EXCEPTION 'a busy refusal must not reserve, used %', pg_temp.used();
    END IF;
    IF NOT public.moti_settle(v_call, 120) THEN
        RAISE EXCEPTION 'settling a pending call must apply';
    END IF;
    IF public.moti_settle(v_call, 120) OR public.moti_keep_call(v_call) THEN
        RAISE EXCEPTION 'a resolved call must not be settled or kept again';
    END IF;
    IF pg_temp.used() <> 120 THEN
        RAISE EXCEPTION 'settlement must count once, used %', pg_temp.used();
    END IF;
END;
$$;

DO $$
DECLARE
    v_call UUID;
BEGIN
    v_call := (public.moti_reserve(pg_temp.user_n(3), 1000) ->> 'callId')::uuid;
    IF NOT public.moti_keep_call(v_call) THEN
        RAISE EXCEPTION 'keeping a pending call must apply';
    END IF;
    IF public.moti_reserve(pg_temp.user_n(4), 1000) ->> 'status' <> 'ok' THEN
        RAISE EXCEPTION 'after a normal timeout (kept) the next call must go on';
    END IF;
    PERFORM public.moti_settle((SELECT id FROM public.moti_calls WHERE state = 'pending'), 0);
    IF pg_temp.used() <> 1120 THEN
        RAISE EXCEPTION 'a kept call keeps its whole reservation, used %', pg_temp.used();
    END IF;
END;
$$;

DO $$
DECLARE
    v_call UUID;
BEGIN
    v_call := (public.moti_reserve(pg_temp.user_n(5), 1000) ->> 'callId')::uuid;
    IF public.moti_reserve(pg_temp.user_n(6), 1000) ->> 'status' <> 'busy' THEN
        RAISE EXCEPTION 'an unconfirmed call must block the very next call';
    END IF;
    IF public.moti_reconcile_call(v_call, 500) THEN
        RAISE EXCEPTION 'a call younger than 30 s may still be in flight and must not be reconciled';
    END IF;
    UPDATE public.moti_calls SET created_at = clock_timestamp() - interval '31 seconds' WHERE id = v_call;
    IF public.moti_reserve(pg_temp.user_n(7), 1000) ->> 'status' <> 'unconfirmed' THEN
        RAISE EXCEPTION 'an old pending call must be reported as unconfirmed';
    END IF;
    IF NOT public.moti_reconcile_call(v_call, 1250006) THEN
        RAISE EXCEPTION 'reconciling an unconfirmed call must apply';
    END IF;
    IF (SELECT state FROM public.moti_calls WHERE id = v_call) <> 'reconciled'
        OR pg_temp.used() <> 1120 + 1250006
        OR (SELECT overrun_at FROM public.moti_budget_months WHERE month = pg_temp.month_now()) IS NULL THEN
        RAISE EXCEPTION 'reconciliation must record the real cost and keep the overrun stop';
    END IF;
    IF public.moti_reserve(pg_temp.user_n(8), 1000) ->> 'status' <> 'budget' THEN
        RAISE EXCEPTION 'after an overrun the month stays stopped until a person clears it';
    END IF;
    UPDATE public.moti_budget_months SET overrun_at = NULL, used_micro_usd = 0 WHERE month = pg_temp.month_now();
    IF public.moti_reserve(pg_temp.user_n(9), 1000) ->> 'status' <> 'ok' THEN
        RAISE EXCEPTION 'after reconciliation and clearing, calls must go on';
    END IF;
    PERFORM public.moti_settle((SELECT id FROM public.moti_calls WHERE state = 'pending'), 0);
END;
$$;

DO $$
DECLARE
    v_call UUID;
BEGIN
    v_call := (public.moti_reserve(pg_temp.user_n(10), 1000) ->> 'callId')::uuid;
    PERFORM public.moti_settle(v_call, 4000);
    IF (SELECT overrun_at FROM public.moti_budget_months WHERE month = pg_temp.month_now()) IS NULL THEN
        RAISE EXCEPTION 'a settled overrun must stop the month';
    END IF;
    UPDATE public.moti_budget_months SET overrun_at = NULL, used_micro_usd = 0 WHERE month = pg_temp.month_now();
END;
$$;

DO $$
DECLARE
    v_call UUID;
    v_n INTEGER;
BEGIN
    UPDATE public.moti_budget_months SET cap_micro_usd = 3000, used_micro_usd = 0 WHERE month = pg_temp.month_now();
    FOR v_n IN 11..13 LOOP
        v_call := (public.moti_reserve(pg_temp.user_n(v_n), 1000) ->> 'callId')::uuid;
        PERFORM public.moti_keep_call(v_call);
    END LOOP;
    IF public.moti_reserve(pg_temp.user_n(14), 1) ->> 'status' <> 'budget' THEN
        RAISE EXCEPTION 'kept reservations must still count against the cap';
    END IF;
    UPDATE public.moti_pilot SET active = false;
    INSERT INTO public.moti_pilot(max_calls, max_reserved_micro_usd) VALUES (1, 260000);
    UPDATE public.moti_budget_months SET cap_micro_usd = 5000000, used_micro_usd = 0 WHERE month = pg_temp.month_now();
    PERFORM public.moti_settle((public.moti_reserve(pg_temp.user_n(15), 1000) ->> 'callId')::uuid, 10);
    IF public.moti_reserve(pg_temp.user_n(16), 1000) ->> 'status' <> 'pilot_limit' THEN
        RAISE EXCEPTION 'the pilot stop must still apply';
    END IF;
    DELETE FROM public.moti_pilot WHERE max_calls = 1;
END;
$$;

DELETE FROM public.moti_rate_limits;
UPDATE public.moti_budget_months SET cap_micro_usd = 5000000, used_micro_usd = 0, requests = 0, overrun_at = NULL;

SELECT 'moti unconfirmed call checks passed' AS result;

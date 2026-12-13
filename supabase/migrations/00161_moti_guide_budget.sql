-- Moti guided help: global monthly AI budget and per-user rate limit.
-- Only the moti-guide Edge Function (service_role) reads or writes these rows.
-- Design: docs/superpowers/specs/2026-12-12-moti-guide-backend.md

CREATE TABLE public.moti_budget_months (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    month DATE NOT NULL UNIQUE CHECK (month = date_trunc('month', month)::date),
    cap_micro_usd BIGINT NOT NULL DEFAULT 5000000 CHECK (cap_micro_usd BETWEEN 0 AND 5000000),
    used_micro_usd BIGINT NOT NULL DEFAULT 0 CHECK (used_micro_usd >= 0),
    requests INTEGER NOT NULL DEFAULT 0 CHECK (requests >= 0),
    alert_80_at TIMESTAMPTZ,
    overrun_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE public.moti_rate_limits (
    user_id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
    day DATE NOT NULL,
    day_count INTEGER NOT NULL DEFAULT 0 CHECK (day_count >= 0),
    minute_start TIMESTAMPTZ NOT NULL,
    minute_count INTEGER NOT NULL DEFAULT 0 CHECK (minute_count >= 0),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX moti_rate_limits_day_idx ON public.moti_rate_limits(day);

-- Pilot stop: while a row is active, model calls stop after max_calls or once
-- the cumulative reservations would pass max_reserved_micro_usd. Settlement
-- never lowers these counters. Ending the pilot is a deliberate UPDATE.
CREATE TABLE public.moti_pilot (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    active BOOLEAN NOT NULL DEFAULT true,
    max_calls INTEGER NOT NULL CHECK (max_calls BETWEEN 0 AND 1000),
    max_reserved_micro_usd BIGINT NOT NULL CHECK (max_reserved_micro_usd BETWEEN 0 AND 5000000),
    calls INTEGER NOT NULL DEFAULT 0 CHECK (calls >= 0),
    reserved_micro_usd BIGINT NOT NULL DEFAULT 0 CHECK (reserved_micro_usd >= 0),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX moti_pilot_one_active_idx ON public.moti_pilot((true)) WHERE active;

INSERT INTO public.moti_pilot(max_calls, max_reserved_micro_usd) VALUES (40, 260000);

ALTER TABLE public.moti_budget_months ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.moti_rate_limits ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.moti_pilot ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.moti_budget_months FROM PUBLIC, anon, authenticated;
REVOKE ALL ON TABLE public.moti_rate_limits FROM PUBLIC, anon, authenticated;
REVOKE ALL ON TABLE public.moti_pilot FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.moti_budget_months TO service_role;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.moti_rate_limits TO service_role;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.moti_pilot TO service_role;

-- Takes one rate slot for the user and reserves the amount on this month's
-- budget in the same transaction. Returns {status: ok|rate_limited|pilot_limit|budget}.
-- The budget is one conditional UPDATE on the month row, so concurrent
-- reservations serialize on that row and their sum never passes the cap.
CREATE FUNCTION public.moti_reserve(p_user_id UUID, p_amount_micro_usd BIGINT)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_now TIMESTAMPTZ := clock_timestamp();
    v_day DATE := (clock_timestamp() AT TIME ZONE 'Europe/Bucharest')::date;
    v_month DATE := date_trunc('month', clock_timestamp() AT TIME ZONE 'Europe/Bucharest')::date;
    v_minute TIMESTAMPTZ := date_trunc('minute', clock_timestamp());
    v_rate public.moti_rate_limits%ROWTYPE;
    v_pilot public.moti_pilot%ROWTYPE;
    v_alert_before TIMESTAMPTZ;
    v_used BIGINT;
    v_cap BIGINT;
BEGIN
    IF p_user_id IS NULL OR p_amount_micro_usd IS NULL
        OR p_amount_micro_usd <= 0 OR p_amount_micro_usd > 100000 THEN
        RAISE EXCEPTION 'invalid moti reservation' USING ERRCODE = '22023';
    END IF;

    INSERT INTO public.moti_rate_limits(user_id, day, minute_start)
    VALUES (p_user_id, v_day, v_minute)
    ON CONFLICT (user_id) DO NOTHING;

    SELECT * INTO v_rate FROM public.moti_rate_limits
    WHERE user_id = p_user_id
    FOR UPDATE;

    IF v_rate.day <> v_day THEN
        v_rate.day := v_day;
        v_rate.day_count := 0;
    END IF;
    IF v_rate.minute_start <> v_minute THEN
        v_rate.minute_start := v_minute;
        v_rate.minute_count := 0;
    END IF;

    IF v_rate.day_count >= 20 OR v_rate.minute_count >= 3 THEN
        RETURN jsonb_build_object('status', 'rate_limited');
    END IF;

    SELECT * INTO v_pilot FROM public.moti_pilot
    WHERE active
    FOR UPDATE;

    IF v_pilot.id IS NOT NULL AND (
        v_pilot.calls >= v_pilot.max_calls
        OR v_pilot.reserved_micro_usd + p_amount_micro_usd > v_pilot.max_reserved_micro_usd
    ) THEN
        RETURN jsonb_build_object('status', 'pilot_limit');
    END IF;

    INSERT INTO public.moti_budget_months(month)
    VALUES (v_month)
    ON CONFLICT (month) DO NOTHING;

    SELECT alert_80_at INTO v_alert_before FROM public.moti_budget_months
    WHERE month = v_month
    FOR UPDATE;

    UPDATE public.moti_budget_months
    SET used_micro_usd = used_micro_usd + p_amount_micro_usd,
        requests = requests + 1,
        alert_80_at = CASE
            WHEN alert_80_at IS NULL
                AND (used_micro_usd + p_amount_micro_usd) * 5 >= cap_micro_usd * 4
            THEN v_now
            ELSE alert_80_at
        END,
        updated_at = v_now
    WHERE month = v_month
        AND overrun_at IS NULL
        AND used_micro_usd + p_amount_micro_usd <= cap_micro_usd
    RETURNING used_micro_usd, cap_micro_usd INTO v_used, v_cap;

    IF NOT FOUND THEN
        RETURN jsonb_build_object('status', 'budget');
    END IF;

    IF v_pilot.id IS NOT NULL THEN
        UPDATE public.moti_pilot
        SET calls = calls + 1,
            reserved_micro_usd = reserved_micro_usd + p_amount_micro_usd,
            updated_at = v_now
        WHERE id = v_pilot.id;
    END IF;

    UPDATE public.moti_rate_limits
    SET day = v_rate.day,
        day_count = v_rate.day_count + 1,
        minute_start = v_rate.minute_start,
        minute_count = v_rate.minute_count + 1,
        updated_at = v_now
    WHERE user_id = p_user_id;

    DELETE FROM public.moti_rate_limits
    WHERE user_id IN (
        SELECT user_id FROM public.moti_rate_limits
        WHERE day < v_day - 1
        FOR UPDATE SKIP LOCKED
    );

    RETURN jsonb_build_object(
        'status', 'ok',
        'month', v_month,
        'usedMicroUsd', v_used,
        'capMicroUsd', v_cap,
        'alert', v_alert_before IS NULL AND v_used * 5 >= v_cap * 4
    );
END;
$$;

-- Replaces a reservation with the real cost. A failed provider call that was
-- never processed settles with 0; an unknown outcome is not settled at all.
-- A real cost above its reservation is still recorded (it was spent), and it
-- stops the month: overrun_at is set and moti_reserve refuses until a person
-- checks the bound and clears it.
CREATE FUNCTION public.moti_settle(
    p_month DATE,
    p_reserved_micro_usd BIGINT,
    p_actual_micro_usd BIGINT
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
    IF p_month IS NULL OR p_reserved_micro_usd IS NULL OR p_actual_micro_usd IS NULL
        OR p_reserved_micro_usd <= 0 OR p_reserved_micro_usd > 100000
        OR p_actual_micro_usd < 0 OR p_actual_micro_usd > 1000000000000 THEN
        RAISE EXCEPTION 'invalid moti settlement' USING ERRCODE = '22023';
    END IF;

    UPDATE public.moti_budget_months
    SET used_micro_usd = greatest(0, used_micro_usd - p_reserved_micro_usd + p_actual_micro_usd),
        overrun_at = CASE
            WHEN p_actual_micro_usd > p_reserved_micro_usd THEN coalesce(overrun_at, clock_timestamp())
            ELSE overrun_at
        END,
        updated_at = clock_timestamp()
    WHERE month = p_month;
END;
$$;

-- Last resort when the settlement of a cost above its reservation fails:
-- stops the month without touching the amounts.
CREATE FUNCTION public.moti_stop_month(p_month DATE)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
    IF p_month IS NULL OR p_month <> date_trunc('month', p_month)::date THEN
        RAISE EXCEPTION 'invalid moti month' USING ERRCODE = '22023';
    END IF;
    INSERT INTO public.moti_budget_months(month, overrun_at)
    VALUES (p_month, clock_timestamp())
    ON CONFLICT (month) DO UPDATE
    SET overrun_at = coalesce(public.moti_budget_months.overrun_at, clock_timestamp()),
        updated_at = clock_timestamp();
END;
$$;

REVOKE ALL ON FUNCTION public.moti_reserve(UUID, BIGINT) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.moti_settle(DATE, BIGINT, BIGINT) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.moti_stop_month(DATE) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.moti_reserve(UUID, BIGINT) TO service_role;
GRANT EXECUTE ON FUNCTION public.moti_settle(DATE, BIGINT, BIGINT) TO service_role;
GRANT EXECUTE ON FUNCTION public.moti_stop_month(DATE) TO service_role;

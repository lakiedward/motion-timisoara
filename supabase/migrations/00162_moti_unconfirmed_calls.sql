-- Moti: every model call is written as pending in the same transaction as its
-- reservation, and at most one call may be pending at any time. A call that
-- is never confirmed (both writes after the model failed, or the instance
-- died) keeps blocking new calls on every instance until a person reconciles
-- it, so a missing confirmation is never read as success.
-- Design: docs/superpowers/specs/2026-12-12-moti-unconfirmed-calls.md

CREATE TABLE public.moti_calls (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    month DATE NOT NULL REFERENCES public.moti_budget_months(month) ON DELETE RESTRICT,
    reserved_micro_usd BIGINT NOT NULL CHECK (reserved_micro_usd > 0),
    state TEXT NOT NULL DEFAULT 'pending'
        CHECK (state IN ('pending', 'settled', 'kept', 'reconciled')),
    actual_micro_usd BIGINT CHECK (actual_micro_usd >= 0),
    created_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
    resolved_at TIMESTAMPTZ,
    CHECK ((state = 'pending') = (resolved_at IS NULL))
);

CREATE UNIQUE INDEX moti_calls_one_pending_idx ON public.moti_calls((true)) WHERE state = 'pending';
CREATE INDEX moti_calls_resolved_at_idx ON public.moti_calls(resolved_at) WHERE state <> 'pending';

ALTER TABLE public.moti_calls ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.moti_calls FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.moti_calls TO service_role;

-- Same checks and order as 00161, plus the pending gate. Returns
-- {status: ok|rate_limited|busy|unconfirmed|pilot_limit|budget}; ok carries
-- callId. busy: a call is in flight; unconfirmed: a pending call is older
-- than 30 s (the model timeout is 8 s), so it needs reconciliation.
CREATE OR REPLACE FUNCTION public.moti_reserve(p_user_id UUID, p_amount_micro_usd BIGINT)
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
    v_pending_since TIMESTAMPTZ;
    v_alert_before TIMESTAMPTZ;
    v_used BIGINT;
    v_cap BIGINT;
    v_call UUID;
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

    PERFORM pg_advisory_xact_lock(hashtextextended('public.moti_calls', 0));

    SELECT created_at INTO v_pending_since FROM public.moti_calls
    WHERE state = 'pending';
    IF FOUND THEN
        RETURN jsonb_build_object(
            'status',
            CASE WHEN v_pending_since < v_now - interval '30 seconds' THEN 'unconfirmed' ELSE 'busy' END
        );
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

    INSERT INTO public.moti_calls(month, reserved_micro_usd)
    VALUES (v_month, p_amount_micro_usd)
    RETURNING id INTO v_call;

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

    DELETE FROM public.moti_calls
    WHERE id IN (
        SELECT id FROM public.moti_calls
        WHERE state <> 'pending' AND resolved_at < v_now - interval '100 days'
        FOR UPDATE SKIP LOCKED
    );

    RETURN jsonb_build_object(
        'status', 'ok',
        'callId', v_call,
        'month', v_month,
        'usedMicroUsd', v_used,
        'capMicroUsd', v_cap,
        'alert', v_alert_before IS NULL AND v_used * 5 >= v_cap * 4
    );
END;
$$;

DROP FUNCTION public.moti_settle(DATE, BIGINT, BIGINT);

-- Resolves a pending call with its real cost (0 when the provider refused
-- it). The amount reserved is read from the call, not trusted from the
-- caller. Returns false when the call is not pending (already resolved), so
-- a repeated settlement never counts twice. A cost above the reservation is
-- recorded and stops the month (overrun_at), as in 00161.
CREATE FUNCTION public.moti_settle(p_call_id UUID, p_actual_micro_usd BIGINT)
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_call public.moti_calls%ROWTYPE;
BEGIN
    IF p_call_id IS NULL OR p_actual_micro_usd IS NULL
        OR p_actual_micro_usd < 0 OR p_actual_micro_usd > 1000000000000 THEN
        RAISE EXCEPTION 'invalid moti settlement' USING ERRCODE = '22023';
    END IF;

    SELECT * INTO v_call FROM public.moti_calls
    WHERE id = p_call_id
    FOR UPDATE;
    IF NOT FOUND OR v_call.state <> 'pending' THEN
        RETURN false;
    END IF;

    UPDATE public.moti_budget_months
    SET used_micro_usd = greatest(0, used_micro_usd - v_call.reserved_micro_usd + p_actual_micro_usd),
        overrun_at = CASE
            WHEN p_actual_micro_usd > v_call.reserved_micro_usd THEN coalesce(overrun_at, clock_timestamp())
            ELSE overrun_at
        END,
        updated_at = clock_timestamp()
    WHERE month = v_call.month;

    UPDATE public.moti_calls
    SET state = 'settled', actual_micro_usd = p_actual_micro_usd, resolved_at = clock_timestamp()
    WHERE id = p_call_id;
    RETURN true;
END;
$$;

-- Resolves a pending call whose cost is unknown but bounded by its
-- reservation (timeout, network error, 5xx, answer without usage): the
-- whole reservation stays counted and new calls can go on.
CREATE FUNCTION public.moti_keep_call(p_call_id UUID)
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
    IF p_call_id IS NULL THEN
        RAISE EXCEPTION 'invalid moti call' USING ERRCODE = '22023';
    END IF;
    UPDATE public.moti_calls
    SET state = 'kept', resolved_at = clock_timestamp()
    WHERE id = p_call_id AND state = 'pending';
    RETURN FOUND;
END;
$$;

-- Controlled reconciliation, run by a person after checking the provider's
-- usage for that call: records the real cost of an unconfirmed call (older
-- than 30 s), which frees the gate. A cost above the reservation still sets
-- overrun_at, which a person clears separately.
CREATE FUNCTION public.moti_reconcile_call(p_call_id UUID, p_actual_micro_usd BIGINT)
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_call public.moti_calls%ROWTYPE;
BEGIN
    IF p_call_id IS NULL OR p_actual_micro_usd IS NULL
        OR p_actual_micro_usd < 0 OR p_actual_micro_usd > 1000000000000 THEN
        RAISE EXCEPTION 'invalid moti reconciliation' USING ERRCODE = '22023';
    END IF;

    SELECT * INTO v_call FROM public.moti_calls
    WHERE id = p_call_id
    FOR UPDATE;
    IF NOT FOUND OR v_call.state <> 'pending'
        OR v_call.created_at >= clock_timestamp() - interval '30 seconds' THEN
        RETURN false;
    END IF;

    UPDATE public.moti_budget_months
    SET used_micro_usd = greatest(0, used_micro_usd - v_call.reserved_micro_usd + p_actual_micro_usd),
        overrun_at = CASE
            WHEN p_actual_micro_usd > v_call.reserved_micro_usd THEN coalesce(overrun_at, clock_timestamp())
            ELSE overrun_at
        END,
        updated_at = clock_timestamp()
    WHERE month = v_call.month;

    UPDATE public.moti_calls
    SET state = 'reconciled', actual_micro_usd = p_actual_micro_usd, resolved_at = clock_timestamp()
    WHERE id = p_call_id;
    RETURN true;
END;
$$;

REVOKE ALL ON FUNCTION public.moti_reserve(UUID, BIGINT) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.moti_settle(UUID, BIGINT) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.moti_keep_call(UUID) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.moti_reconcile_call(UUID, BIGINT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.moti_reserve(UUID, BIGINT) TO service_role;
GRANT EXECUTE ON FUNCTION public.moti_settle(UUID, BIGINT) TO service_role;
GRANT EXECUTE ON FUNCTION public.moti_keep_call(UUID) TO service_role;
GRANT EXECUTE ON FUNCTION public.moti_reconcile_call(UUID, BIGINT) TO service_role;

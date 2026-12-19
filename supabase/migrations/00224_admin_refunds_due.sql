DO $$ BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_attribute WHERE attrelid = 'public.payments'::regclass
        AND attname = 'deposit_paid_at' AND NOT attisdropped) THEN
        RAISE EXCEPTION 'Aplică întâi 00203: lipsește payments.deposit_paid_at';
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_attribute WHERE attrelid = 'public.payments'::regclass
        AND attname = 'refund_required_at' AND NOT attisdropped) THEN
        RAISE EXCEPTION 'Aplică întâi 00219: lipsește payments.refund_required_at';
    END IF;
END $$;

CREATE FUNCTION public.get_admin_refunds_due()
RETURNS TABLE (
    source TEXT, id UUID, kind TEXT, offer_title TEXT, participant_name TEXT, is_adult BOOLEAN,
    payer_name TEXT, payer_email TEXT, receiver_name TEXT, method TEXT, card_brand TEXT, card_last4 TEXT,
    amount BIGINT, amount_refunded BIGINT, stripe_fee_amount BIGINT, currency TEXT, status TEXT, gateway_ref TEXT,
    created_at TIMESTAMPTZ, paid_at TIMESTAMPTZ, enrollment_status TEXT, refunds JSONB, transferred BOOLEAN,
    receiver_kind TEXT, platform_fee_amount BIGINT, organizer_payout_amount BIGINT,
    deposit_amount BIGINT, deposit_paid_at TIMESTAMPTZ, collected_amount BIGINT, balance_amount BIGINT
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
    IF NOT private.caller_is_active_admin() THEN
        RAISE EXCEPTION 'Doar administratorii văd plățile de rambursat' USING ERRCODE = '42501';
    END IF;
    RETURN QUERY
    WITH due AS MATERIALIZED (
        SELECT payment.id, payment.refund_required_at, coalesce(payment.paid_at, payment.created_at) AS moment
        FROM public.payments payment
        WHERE payment.refund_required_at IS NOT NULL AND payment.amount_refunded < payment.amount
    ),
    periods AS (
        SELECT min(due.moment) AS starts_at, max(due.moment) + INTERVAL '1 microsecond' AS ends_at
        FROM due GROUP BY date_trunc('quarter', due.moment)
    )
    SELECT history.* FROM periods
    CROSS JOIN LATERAL public.get_admin_payments(periods.starts_at, periods.ends_at) history
    JOIN due ON due.id = history.id
    WHERE history.source = 'PAYMENT'
    ORDER BY due.refund_required_at, due.id;
END;
$$;
REVOKE ALL ON FUNCTION public.get_admin_refunds_due() FROM PUBLIC, anon, service_role;
GRANT EXECUTE ON FUNCTION public.get_admin_refunds_due() TO authenticated;

NOTIFY pgrst, 'reload schema';

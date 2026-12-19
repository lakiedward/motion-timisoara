DO $$ BEGIN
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
    SELECT history.* FROM public.payments payment
    CROSS JOIN LATERAL public.get_admin_payments(
        coalesce(payment.paid_at, payment.created_at),
        coalesce(payment.paid_at, payment.created_at) + INTERVAL '1 microsecond'
    ) history
    WHERE payment.refund_required_at IS NOT NULL AND payment.amount_refunded < payment.amount
      AND history.source = 'PAYMENT' AND history.id = payment.id
    ORDER BY payment.refund_required_at, payment.id;
END;
$$;
REVOKE ALL ON FUNCTION public.get_admin_refunds_due() FROM PUBLIC, anon, service_role;
GRANT EXECUTE ON FUNCTION public.get_admin_refunds_due() TO authenticated;

NOTIFY pgrst, 'reload schema';

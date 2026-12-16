-- Admin payment history shows the Stripe cost withheld by the platform and what reaches the organizer.
-- The platform keeps no commission of its own (terms): after the Stripe fee settlement platform_fee_amount is the
-- withheld Stripe fee, never more than stripe_fee_amount; before it, the checkout ceiling.
-- Builds on 00186 (get_admin_payments with the actual receiver). payments.platform_fee_amount and
-- payments.coach_payout_amount are written at checkout (the ceiling application fee) and corrected by the Stripe fee
-- settlement in stripe-webhook (the exact withheld fee); until now the admin could only read them in Stripe.
--
-- public.get_admin_payments(p_from, p_to)
--   Same ADMIN check, interval check, rows, order, receiver and grants as 00186, plus two last columns:
--   platform_fee_amount (payments.platform_fee_amount, bani) and organizer_payout_amount
--   (payments.coach_payout_amount, bani; the club's share too when a club received the payment).
--   Both are NULL for cash payments, card payments kept on the platform and subscription invoices.
--   The return type changes, so the function is dropped and created again with the same grants.

DROP FUNCTION IF EXISTS public.get_admin_payments(TIMESTAMPTZ, TIMESTAMPTZ);

CREATE FUNCTION public.get_admin_payments(p_from TIMESTAMPTZ, p_to TIMESTAMPTZ)
RETURNS TABLE (
    source TEXT,
    id UUID,
    kind TEXT,
    offer_title TEXT,
    participant_name TEXT,
    is_adult BOOLEAN,
    payer_name TEXT,
    payer_email TEXT,
    receiver_name TEXT,
    method TEXT,
    card_brand TEXT,
    card_last4 TEXT,
    amount BIGINT,
    amount_refunded BIGINT,
    stripe_fee_amount BIGINT,
    currency TEXT,
    status TEXT,
    gateway_ref TEXT,
    created_at TIMESTAMPTZ,
    paid_at TIMESTAMPTZ,
    enrollment_status TEXT,
    refunds JSONB,
    transferred BOOLEAN,
    receiver_kind TEXT,
    platform_fee_amount BIGINT,
    organizer_payout_amount BIGINT
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
    IF NOT private.caller_is_active_admin() THEN
        RAISE EXCEPTION 'Doar administratorii văd istoricul plăților' USING ERRCODE = '42501';
    END IF;
    IF p_from IS NULL OR p_to IS NULL OR p_to < p_from OR p_to - p_from > INTERVAL '1 year 1 day' THEN
        RAISE EXCEPTION 'Intervalul trebuie să aibă cel mult un an' USING ERRCODE = '22023';
    END IF;

    RETURN QUERY
    WITH offers AS (
        SELECT 'COURSE'::TEXT AS kind, c.id, c.name AS title, c.coach_id, c.club_id, c.payment_recipient
        FROM public.courses c
        UNION ALL
        SELECT 'ACTIVITY', a.id, a.name, a.coach_id, a.club_id, a.payment_recipient FROM public.activities a
        UNION ALL
        SELECT 'CAMP', t.id, t.title, t.coach_id, t.club_id, CASE WHEN t.club_id IS NULL THEN 'COACH' ELSE 'CLUB' END
        FROM public.camps t
        UNION ALL
        SELECT 'COMPETITION', m.id, m.title, m.coach_id, m.club_id, CASE WHEN m.club_id IS NULL THEN 'COACH' ELSE 'CLUB' END
        FROM public.competitions m
    ),
    refund_lists AS (
        SELECT r.payment_id, r.subscription_invoice_id,
            jsonb_agg(jsonb_build_object(
                'id', r.id, 'amount', r.amount, 'status', r.status, 'reason', r.reason,
                'origin', r.origin, 'admin_name', r.admin_name, 'failure_reason', r.failure_reason,
                'cancel_enrollment', r.cancel_enrollment, 'created_at', r.created_at
            ) ORDER BY r.created_at) AS items
        FROM public.payment_refunds r
        GROUP BY r.payment_id, r.subscription_invoice_id
    ),
    paid AS (
        SELECT payment.*, enrollment.kind AS enrollment_kind, enrollment.child_id, enrollment.adult_profile_id,
            enrollment.status AS enrollment_state, offer.title AS offer_name, offer.payment_recipient,
            club.name AS club_name, club.stripe_account_id AS club_account,
            coach.name AS coach_name, coach_profile.stripe_account_id AS coach_account
        FROM public.payments payment
        JOIN public.enrollments enrollment ON enrollment.id = payment.enrollment_id
        LEFT JOIN offers offer ON offer.kind = enrollment.kind AND offer.id = enrollment.entity_id
        LEFT JOIN public.clubs club ON club.id = offer.club_id
        LEFT JOIN public.profiles coach ON coach.id = offer.coach_id
        LEFT JOIN public.coach_profiles coach_profile ON coach_profile.user_id = offer.coach_id
        WHERE COALESCE(payment.paid_at, payment.created_at) >= p_from
          AND COALESCE(payment.paid_at, payment.created_at) < p_to
    ),
    receivers AS (
        SELECT p.id,
            CASE
                WHEN p.stripe_destination_account IS NOT NULL THEN
                    CASE
                        WHEN p.stripe_destination_account = p.club_account THEN p.club_name
                        WHEN p.stripe_destination_account = p.coach_account THEN p.coach_name
                        WHEN other_club.name IS NOT NULL THEN other_club.name
                        WHEN other_coach.name IS NOT NULL THEN other_coach.name
                        ELSE 'Cont Stripe necunoscut'
                    END
                WHEN p.method = 'CARD' THEN 'Motion România'
                WHEN p.payment_recipient = 'CLUB' AND p.club_name IS NOT NULL THEN p.club_name
                ELSE COALESCE(p.coach_name, p.club_name, 'Motion România')
            END AS name,
            CASE
                WHEN p.stripe_destination_account IS NOT NULL THEN
                    CASE
                        WHEN p.stripe_destination_account = p.club_account THEN 'CLUB'
                        WHEN p.stripe_destination_account = p.coach_account THEN 'COACH'
                        WHEN other_club.name IS NOT NULL THEN 'CLUB'
                        WHEN other_coach.name IS NOT NULL THEN 'COACH'
                        ELSE 'UNKNOWN'
                    END
                WHEN p.method = 'CARD' THEN 'PLATFORM'
                WHEN p.payment_recipient = 'CLUB' AND p.club_name IS NOT NULL THEN 'CLUB'
                WHEN p.coach_name IS NOT NULL THEN 'COACH'
                WHEN p.club_name IS NOT NULL THEN 'CLUB'
                ELSE 'PLATFORM'
            END AS receiver_kind
        FROM paid p
        LEFT JOIN LATERAL (
            SELECT c.name FROM public.clubs c
            WHERE c.stripe_account_id = p.stripe_destination_account
            ORDER BY c.created_at, c.id LIMIT 1
        ) other_club ON p.stripe_destination_account IS NOT NULL
        LEFT JOIN LATERAL (
            SELECT pr.name FROM public.coach_profiles cp
            JOIN public.profiles pr ON pr.id = cp.user_id
            WHERE cp.stripe_account_id = p.stripe_destination_account
            ORDER BY pr.id LIMIT 1
        ) other_coach ON p.stripe_destination_account IS NOT NULL
    ),
    history AS (
    SELECT 'PAYMENT'::TEXT AS source, p.id, p.enrollment_kind, p.offer_name,
        COALESCE(child.name, adult.name), p.child_id IS NULL,
        COALESCE(NULLIF(p.billing_name, ''), parent.name, adult.name),
        COALESCE(NULLIF(p.billing_email, ''), parent.email, adult.email),
        receiver.name,
        p.method, p.card_brand, p.card_last4,
        p.amount, p.amount_refunded, p.stripe_fee_amount, p.currency,
        p.status, p.gateway_txn_id, p.created_at, p.paid_at,
        p.enrollment_state, COALESCE(refund.items, '[]'::JSONB), p.stripe_destination_account IS NOT NULL,
        receiver.receiver_kind, p.platform_fee_amount, p.coach_payout_amount
    FROM paid p
    JOIN receivers receiver ON receiver.id = p.id
    LEFT JOIN public.children child ON child.id = p.child_id
    LEFT JOIN public.profiles parent ON parent.id = child.parent_id
    LEFT JOIN public.profiles adult ON adult.id = p.adult_profile_id
    LEFT JOIN refund_lists refund ON refund.payment_id = p.id
    UNION ALL
    SELECT 'SUBSCRIPTION_INVOICE'::TEXT, invoice.id, invoice.subscriber_type,
        COALESCE(plan.name, invoice.plan_code, 'Abonament'), NULL::TEXT, false,
        COALESCE(sub_club.name, sub_coach.name, invoice.subscriber_name, invoice.billing_name),
        COALESCE(invoice.billing_email, sub_club.email, sub_coach.email),
        'Motion România'::TEXT, 'CARD'::TEXT, invoice.card_brand, invoice.card_last4,
        invoice.amount, invoice.amount_refunded, NULL::BIGINT, invoice.currency,
        CASE invoice.status WHEN 'PAID' THEN 'SUCCEEDED' ELSE invoice.status END,
        invoice.stripe_invoice_id, invoice.created_at, invoice.paid_at, NULL::TEXT,
        COALESCE(refund.items, '[]'::JSONB), false, 'PLATFORM'::TEXT, NULL::BIGINT, NULL::BIGINT
    FROM public.subscription_invoices invoice
    LEFT JOIN public.subscriptions sub ON sub.id = invoice.subscription_id
    LEFT JOIN public.clubs sub_club ON sub_club.id = sub.club_id
    LEFT JOIN public.profiles sub_coach ON sub_coach.id = sub.coach_user_id
    LEFT JOIN public.subscription_plans plan
        ON plan.code = invoice.plan_code AND plan.subscriber_type = invoice.subscriber_type
    LEFT JOIN refund_lists refund ON refund.subscription_invoice_id = invoice.id
    WHERE COALESCE(invoice.paid_at, invoice.created_at) >= p_from
      AND COALESCE(invoice.paid_at, invoice.created_at) < p_to
    )
    SELECT h.* FROM history h
    ORDER BY COALESCE(h.paid_at, h.created_at) DESC, h.id;
END;
$$;
REVOKE ALL ON FUNCTION public.get_admin_payments(TIMESTAMPTZ, TIMESTAMPTZ) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_admin_payments(TIMESTAMPTZ, TIMESTAMPTZ) TO authenticated;

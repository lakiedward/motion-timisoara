-- 00191 — A partially refunded payment is PARTIAL, a fully refunded one REFUNDED (Tudor's Stripe test, 2026-12-16).
--
-- Number 00191, reserved in Shared/Motion/migratii-rezervate.md: 00187 (PR #556, merged), 00188 (PR #557), 00189 (PR #559)
-- and 00190 (PR #564) are taken by open PRs.
--
-- Until now private.refresh_refunded_total only switched a payment to REFUNDED when the full amount was refunded,
-- so a partial refund left payments.status = 'SUCCEEDED' while the admin history showed „Rambursată parțial”.
-- 1. refresh_refunded_total: refunded > 0 and < amount -> PARTIAL; refunded >= amount -> REFUNDED; nothing
--    refunded -> back to SUCCEEDED. Only collected payments (SUCCEEDED, PARTIAL, REFUNDED) change status.
--    Subscription invoices are unchanged.
-- 2. The readers that meant "collected" with status = 'SUCCEEDED' also accept PARTIAL, so a partial refund keeps
--    the same behaviour as before: begin_payment_refund (a second partial refund), get_card_payments_month
--    (monthly card totals), get_cash_payments (recent confirmed cash) and the ACTIVE replay in save_enrollment_batch.
--    Bodies are the latest ones (00119, 00171, 00169); only the status conditions changed.
-- 3. Existing payments are corrected from amount_refunded.

CREATE OR REPLACE FUNCTION private.refresh_refunded_total(p_payment_id UUID, p_invoice_id UUID)
RETURNS VOID
LANGUAGE plpgsql
SET search_path = ''
AS $$
DECLARE
    v_total BIGINT;
BEGIN
    IF p_payment_id IS NOT NULL THEN
        SELECT COALESCE(sum(r.amount), 0) INTO v_total
        FROM public.payment_refunds r
        WHERE r.payment_id = p_payment_id AND r.status = 'succeeded';
        UPDATE public.payments p
        SET amount_refunded = LEAST(v_total, p.amount),
            status = CASE
                WHEN v_total > 0 AND v_total >= p.amount AND p.status IN ('SUCCEEDED', 'PARTIAL', 'REFUNDED') THEN 'REFUNDED'
                WHEN v_total > 0 AND p.status IN ('SUCCEEDED', 'PARTIAL', 'REFUNDED') THEN 'PARTIAL'
                WHEN v_total = 0 AND p.status IN ('PARTIAL', 'REFUNDED') THEN 'SUCCEEDED'
                ELSE p.status END,
            updated_at = now()
        WHERE p.id = p_payment_id;
    END IF;
    IF p_invoice_id IS NOT NULL THEN
        SELECT COALESCE(sum(r.amount), 0) INTO v_total
        FROM public.payment_refunds r
        WHERE r.subscription_invoice_id = p_invoice_id AND r.status = 'succeeded';
        UPDATE public.subscription_invoices i
        SET amount_refunded = LEAST(v_total, i.amount),
            status = CASE
                WHEN v_total >= i.amount AND i.amount > 0 AND i.status IN ('PAID', 'REFUNDED') THEN 'REFUNDED'
                WHEN v_total < i.amount AND i.status = 'REFUNDED' THEN 'PAID'
                ELSE i.status END
        WHERE i.id = p_invoice_id;
    END IF;
END;
$$;
REVOKE ALL ON FUNCTION private.refresh_refunded_total(UUID, UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION private.refresh_refunded_total(UUID, UUID) TO service_role;

CREATE OR REPLACE FUNCTION public.begin_payment_refund(
    p_source TEXT,
    p_source_id UUID,
    p_amount BIGINT,
    p_reason TEXT,
    p_admin_user_id UUID,
    p_cancel_enrollment BOOLEAN
)
RETURNS public.payment_refunds
LANGUAGE plpgsql
SET search_path = ''
AS $$
DECLARE
    v_admin public.profiles%ROWTYPE;
    v_payment public.payments%ROWTYPE;
    v_invoice public.subscription_invoices%ROWTYPE;
    v_reserved BIGINT;
    v_refund public.payment_refunds;
    v_payer TEXT;
    v_description TEXT;
BEGIN
    SELECT * INTO v_admin FROM public.profiles WHERE id = p_admin_user_id;
    IF NOT FOUND OR v_admin.role <> 'ADMIN' OR v_admin.deleted_at IS NOT NULL THEN
        RAISE EXCEPTION 'Doar un administrator poate rambursa' USING ERRCODE = '42501';
    END IF;
    IF p_amount IS NULL OR p_amount <= 0 THEN
        RAISE EXCEPTION 'Suma de rambursat trebuie să fie pozitivă' USING ERRCODE = '22023';
    END IF;
    IF p_reason IS NULL OR char_length(btrim(p_reason)) NOT BETWEEN 3 AND 500 THEN
        RAISE EXCEPTION 'Motivul trebuie să aibă între 3 și 500 de caractere' USING ERRCODE = '22023';
    END IF;

    IF p_source = 'PAYMENT' THEN
        SELECT * INTO v_payment FROM public.payments WHERE id = p_source_id FOR UPDATE;
        IF NOT FOUND THEN
            RAISE EXCEPTION 'Plata nu există' USING ERRCODE = 'P0002';
        END IF;
        IF v_payment.status NOT IN ('SUCCEEDED', 'PARTIAL', 'REFUNDED') THEN
            RAISE EXCEPTION 'Se pot rambursa doar plățile încasate' USING ERRCODE = '22023';
        END IF;
        SELECT COALESCE(sum(r.amount), 0) INTO v_reserved
        FROM public.payment_refunds r
        WHERE r.payment_id = v_payment.id AND r.status IN ('pending', 'succeeded', 'requires_action');
        IF v_reserved + p_amount > v_payment.amount THEN
            RAISE EXCEPTION 'Suma depășește cât se mai poate rambursa (% bani)', v_payment.amount - v_reserved
                USING ERRCODE = '22023';
        END IF;
        SELECT COALESCE(v_payment.billing_name, parent.name, adult.name),
               concat_ws(' · ', enrollment.kind, child.name)
        INTO v_payer, v_description
        FROM public.enrollments enrollment
        LEFT JOIN public.children child ON child.id = enrollment.child_id
        LEFT JOIN public.profiles parent ON parent.id = child.parent_id
        LEFT JOIN public.profiles adult ON adult.id = enrollment.adult_profile_id
        WHERE enrollment.id = v_payment.enrollment_id;
        INSERT INTO public.payment_refunds (
            payment_id, method, amount, currency, reason, status, origin, admin_user_id, admin_name,
            payer_snapshot, description_snapshot, reverse_transfer, cancel_enrollment
        ) VALUES (
            v_payment.id, v_payment.method, p_amount, v_payment.currency, btrim(p_reason),
            CASE WHEN v_payment.method = 'CASH' THEN 'succeeded' ELSE 'pending' END,
            'ADMIN', v_admin.id, v_admin.name, left(v_payer, 200), left(v_description, 300),
            v_payment.method = 'CARD' AND v_payment.stripe_destination_account IS NOT NULL,
            COALESCE(p_cancel_enrollment, false) AND v_reserved + p_amount = v_payment.amount
        ) RETURNING * INTO v_refund;
    ELSIF p_source = 'SUBSCRIPTION_INVOICE' THEN
        SELECT * INTO v_invoice FROM public.subscription_invoices WHERE id = p_source_id FOR UPDATE;
        IF NOT FOUND THEN
            RAISE EXCEPTION 'Factura nu există' USING ERRCODE = 'P0002';
        END IF;
        IF v_invoice.status NOT IN ('PAID', 'REFUNDED') OR v_invoice.stripe_payment_intent_id IS NULL THEN
            RAISE EXCEPTION 'Se pot rambursa doar facturile plătite cu cardul' USING ERRCODE = '22023';
        END IF;
        SELECT COALESCE(sum(r.amount), 0) INTO v_reserved
        FROM public.payment_refunds r
        WHERE r.subscription_invoice_id = v_invoice.id AND r.status IN ('pending', 'succeeded', 'requires_action');
        IF v_reserved + p_amount > v_invoice.amount THEN
            RAISE EXCEPTION 'Suma depășește cât se mai poate rambursa (% bani)', v_invoice.amount - v_reserved
                USING ERRCODE = '22023';
        END IF;
        INSERT INTO public.payment_refunds (
            subscription_invoice_id, method, amount, currency, reason, status, origin, admin_user_id,
            admin_name, payer_snapshot, description_snapshot
        ) VALUES (
            v_invoice.id, 'CARD', p_amount, v_invoice.currency, btrim(p_reason), 'pending', 'ADMIN',
            v_admin.id, v_admin.name, left(COALESCE(v_invoice.subscriber_name, v_invoice.billing_name), 200),
            left(concat_ws(' · ', 'Abonament', v_invoice.plan_code), 300)
        ) RETURNING * INTO v_refund;
    ELSE
        RAISE EXCEPTION 'Sursa rambursării nu este validă' USING ERRCODE = '22023';
    END IF;

    IF v_refund.status = 'succeeded' THEN
        PERFORM private.refresh_refunded_total(v_refund.payment_id, NULL);
        IF v_refund.cancel_enrollment THEN
            UPDATE public.enrollments SET status = 'CANCELLED' WHERE id = v_payment.enrollment_id;
        END IF;
    END IF;
    RETURN v_refund;
END;
$$;
REVOKE ALL ON FUNCTION public.begin_payment_refund(TEXT, UUID, BIGINT, TEXT, UUID, BOOLEAN) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.begin_payment_refund(TEXT, UUID, BIGINT, TEXT, UUID, BOOLEAN) TO service_role;

CREATE OR REPLACE FUNCTION public.get_card_payments_month(p_as TEXT DEFAULT NULL)
RETURNS TABLE(month_start DATE, collected BIGINT, stripe_fee BIGINT, net BIGINT,
    payment_count INTEGER, unsettled_count INTEGER)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_uid UUID := (SELECT auth.uid());
    v_role TEXT;
    v_subject TEXT;
    v_account TEXT;
    v_month DATE := date_trunc('month', now() AT TIME ZONE 'Europe/Bucharest')::DATE;
BEGIN
    SELECT p.role INTO v_role FROM public.profiles p
    WHERE p.id = v_uid AND p.enabled AND p.deleted_at IS NULL;
    IF v_uid IS NULL OR v_role IS NULL OR v_role NOT IN ('COACH', 'CLUB') THEN
        RAISE EXCEPTION 'Nu ai acces la plățile online'
            USING ERRCODE = '42501';
    END IF;
    IF p_as IS NOT NULL AND p_as NOT IN ('coach', 'club') THEN
        RAISE EXCEPTION 'INVALID_REQUEST' USING ERRCODE = '22023';
    END IF;
    IF v_role = 'CLUB' AND p_as = 'coach' THEN
        RAISE EXCEPTION 'Un cont de club nu poate lucra ca antrenor'
            USING ERRCODE = '42501';
    END IF;

    v_subject := coalesce(p_as, CASE WHEN v_role = 'CLUB' THEN 'club' ELSE 'coach' END);
    IF v_subject = 'coach' THEN
        SELECT cp.stripe_account_id INTO v_account
        FROM public.coach_profiles cp WHERE cp.user_id = v_uid;
    ELSE
        IF v_role = 'COACH' AND NOT EXISTS (
            SELECT 1 FROM public.clubs c WHERE c.owner_user_id = v_uid
        ) THEN
            RAISE EXCEPTION 'Contul tău nu deține un club'
                USING ERRCODE = '42501';
        END IF;
        SELECT c.stripe_account_id INTO v_account
        FROM public.clubs c WHERE c.owner_user_id = v_uid;
    END IF;

    RETURN QUERY
    SELECT v_month,
        COALESCE(SUM(payment.amount), 0)::BIGINT,
        COALESCE(SUM(payment.platform_fee_amount), 0)::BIGINT,
        COALESCE(SUM(payment.coach_payout_amount), 0)::BIGINT,
        COUNT(payment.id)::INTEGER,
        COUNT(payment.id) FILTER (WHERE payment.stripe_fee_amount IS NULL)::INTEGER
    FROM public.payments payment
    WHERE v_account IS NOT NULL
      AND payment.stripe_destination_account = v_account
      AND payment.method = 'CARD'
      AND payment.status IN ('SUCCEEDED', 'PARTIAL')
      AND payment.paid_at >= (v_month::TIMESTAMP AT TIME ZONE 'Europe/Bucharest');
END;
$$;

REVOKE ALL ON FUNCTION public.get_card_payments_month(TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_card_payments_month(TEXT) TO authenticated;

CREATE OR REPLACE FUNCTION public.get_cash_payments()
RETURNS TABLE (
    payment_id UUID,
    enrollment_id UUID,
    kind TEXT,
    entity_id UUID,
    offer_title TEXT,
    participant_name TEXT,
    is_adult BOOLEAN,
    sessions INTEGER,
    amount BIGINT,
    currency TEXT,
    status TEXT,
    created_at TIMESTAMPTZ,
    paid_at TIMESTAMPTZ
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_uid UUID := (SELECT auth.uid());
    v_role TEXT;
BEGIN
    SELECT p.role INTO v_role FROM public.profiles p
    WHERE p.id = v_uid AND p.enabled AND p.deleted_at IS NULL;
    IF v_uid IS NULL OR v_role IS NULL OR v_role NOT IN ('COACH', 'CLUB', 'ADMIN') THEN
        RAISE EXCEPTION 'Nu ai acces la plățile cash'
            USING ERRCODE = '42501';
    END IF;

    RETURN QUERY
    WITH offers AS (
        SELECT 'COURSE'::TEXT AS kind, c.id, c.name AS title, c.coach_id, c.club_id
        FROM public.courses c
        UNION ALL
        SELECT 'ACTIVITY', a.id, a.name, a.coach_id, a.club_id
        FROM public.activities a
        UNION ALL
        SELECT 'CAMP', t.id, t.title, t.coach_id, t.club_id
        FROM public.camps t
    )
    SELECT payment.id, enrollment.id, enrollment.kind, enrollment.entity_id,
        offer.title, COALESCE(child.name, adult.name), enrollment.child_id IS NULL,
        CASE WHEN enrollment.kind = 'COURSE'
            THEN (payment.pricing_snapshot->>'quantity')::INTEGER END,
        payment.amount, payment.currency, payment.status,
        payment.created_at, payment.paid_at
    FROM public.payments payment
    JOIN public.enrollments enrollment ON enrollment.id = payment.enrollment_id
    JOIN offers offer ON offer.kind = enrollment.kind AND offer.id = enrollment.entity_id
    LEFT JOIN public.clubs club ON club.id = offer.club_id
    LEFT JOIN public.children child ON child.id = enrollment.child_id
    LEFT JOIN public.profiles adult ON adult.id = enrollment.adult_profile_id
    WHERE payment.method = 'CASH'
      AND enrollment.status <> 'CANCELLED'
      AND (payment.status = 'PENDING'
        OR (payment.status IN ('SUCCEEDED', 'PARTIAL') AND payment.paid_at > now() - INTERVAL '90 days'))
      AND (v_role = 'ADMIN'
        OR (v_role = 'COACH' AND offer.coach_id = v_uid)
        OR club.owner_user_id = v_uid)
    ORDER BY payment.status = 'PENDING' DESC, payment.created_at DESC, payment.id;
END;
$$;

-- save_enrollment_batch (00149, patched by 00165 and 00166): the replay of an ACTIVE paid enrollment also accepts a
-- PARTIAL payment, as it accepted the same payment while it stayed SUCCEEDED. Only this condition is replaced;
-- stop if it has changed.
DO $migration$
DECLARE
    v_source TEXT := pg_catalog.pg_get_functiondef(
        'public.save_enrollment_batch(uuid,text,uuid,text,jsonb,jsonb)'::REGPROCEDURE);
    v_previous TEXT := $previous$                IF v_payment.id IS NULL OR v_payment.status <> 'SUCCEEDED' OR v_snapshot IS NULL$previous$;
    v_replacement TEXT := $replacement$                IF v_payment.id IS NULL OR v_payment.status NOT IN ('SUCCEEDED', 'PARTIAL') OR v_snapshot IS NULL$replacement$;
BEGIN
    v_source := replace(v_source, E'\r\n', E'\n');
    IF strpos(v_source, v_replacement) > 0 THEN
        RETURN;
    END IF;
    IF strpos(v_source, v_previous) = 0 THEN
        RAISE EXCEPTION 'Unexpected save_enrollment_batch replay check; reconcile the deployed function before applying 00191';
    END IF;
    EXECUTE replace(v_source, v_previous, v_replacement);
END;
$migration$;

UPDATE public.payments
SET status = CASE WHEN amount_refunded >= amount THEN 'REFUNDED' ELSE 'PARTIAL' END,
    updated_at = now()
WHERE status IN ('SUCCEEDED', 'PARTIAL', 'REFUNDED')
  AND amount_refunded > 0
  AND status IS DISTINCT FROM CASE WHEN amount_refunded >= amount THEN 'REFUNDED' ELSE 'PARTIAL' END;

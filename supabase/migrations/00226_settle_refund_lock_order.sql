DO $guard$
BEGIN
    IF (SELECT md5(regexp_replace(prosrc, '\s+', ' ', 'g')) FROM pg_proc
        WHERE oid = to_regprocedure('public.settle_payment_refund(uuid,text,text,text)'))
        IS DISTINCT FROM '21d38eac80386527429325330e125934' THEN
        RAISE EXCEPTION 'settle_payment_refund diferă de varianta verificată; revizuiește migrația 00226';
    END IF;
END;
$guard$;

CREATE OR REPLACE FUNCTION public.settle_payment_refund(
    p_refund_id UUID,
    p_stripe_refund_id TEXT,
    p_status TEXT,
    p_failure_reason TEXT
)
RETURNS public.payment_refunds
LANGUAGE plpgsql
SET search_path = ''
AS $$
DECLARE
    v_refund public.payment_refunds;
    v_was TEXT;
BEGIN
    PERFORM 1 FROM public.enrollments enrollment
        JOIN public.payments payment ON payment.enrollment_id = enrollment.id
        JOIN public.payment_refunds refund ON refund.payment_id = payment.id
        WHERE refund.id = p_refund_id AND refund.cancel_enrollment FOR UPDATE OF enrollment;
    PERFORM 1 FROM public.payments payment
        JOIN public.payment_refunds refund ON refund.payment_id = payment.id
        WHERE refund.id = p_refund_id FOR UPDATE OF payment;
    SELECT status INTO v_was FROM public.payment_refunds WHERE id = p_refund_id FOR UPDATE;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Rambursarea nu există' USING ERRCODE = 'P0002';
    END IF;
    UPDATE public.payment_refunds
    SET stripe_refund_id = COALESCE(p_stripe_refund_id, stripe_refund_id),
        status = p_status,
        failure_reason = left(p_failure_reason, 500)
    WHERE id = p_refund_id
    RETURNING * INTO v_refund;
    PERFORM private.refresh_refunded_total(v_refund.payment_id, v_refund.subscription_invoice_id);
    IF v_refund.status = 'succeeded' AND v_was <> 'succeeded' AND v_refund.cancel_enrollment
       AND v_refund.payment_id IS NOT NULL THEN
        UPDATE public.enrollments e SET status = 'CANCELLED'
        FROM public.payments p
        WHERE p.id = v_refund.payment_id AND e.id = p.enrollment_id;
    END IF;
    RETURN v_refund;
END;
$$;

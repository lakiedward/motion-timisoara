CREATE OR REPLACE FUNCTION pg_temp.erase_unpaid_account(p_profile UUID, p_apply BOOLEAN, p_verified TEXT[])
RETURNS JSONB
LANGUAGE plpgsql
SET search_path = ''
AS $$
DECLARE
    v_enrollments UUID[];
    v_unpaid UUID[];
    v_erased UUID[];
    v_references TEXT[];
    v_keep_account BOOLEAN;
BEGIN
    PERFORM 1 FROM public.profiles WHERE id = p_profile AND role = 'PARENT' AND deleted_at IS NOT NULL FOR UPDATE;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Contul nu este un cont de părinte șters. Nu s-a șters nimic.';
    END IF;
    SELECT coalesce(array_agg(id), '{}') INTO v_enrollments FROM public.enrollments
        WHERE adult_profile_id = p_profile OR child_id IN (SELECT id FROM public.children WHERE parent_id = p_profile);
    PERFORM 1 FROM public.enrollments WHERE id = ANY (v_enrollments) ORDER BY id FOR UPDATE;
    PERFORM 1 FROM public.payments WHERE enrollment_id = ANY (v_enrollments) ORDER BY id FOR UPDATE;

    IF EXISTS (SELECT 1 FROM public.payments WHERE enrollment_id = ANY (v_enrollments)
        AND (release_requested_at IS NOT NULL OR (refund_required_at IS NOT NULL AND amount_refunded < amount)
            OR (method = 'CARD' AND status IN ('PENDING', 'FAILED')
                AND gateway_txn_id IS NOT NULL AND release_confirmed_at IS NULL))) THEN
        RAISE EXCEPTION 'O plată nu este închisă la Stripe sau trebuie restituită. Nu s-a șters nimic.';
    END IF;
    SELECT coalesce(array_agg(payment.id), '{}') INTO v_unpaid FROM public.payments payment
        WHERE enrollment_id = ANY (v_enrollments) AND method = 'CARD' AND status = 'FAILED'
          AND release_confirmed_at IS NOT NULL AND paid_at IS NULL AND amount_refunded = 0
          AND deposit_paid_at IS NULL
          AND NOT EXISTS (SELECT 1 FROM public.payment_refunds WHERE payment_id = payment.id);
    IF v_unpaid = '{}' THEN
        RAISE EXCEPTION 'Contul nu are nicio plată cu cardul închisă fără încasare. Nu s-a șters nimic.';
    END IF;

    v_keep_account := EXISTS (SELECT FROM public.payments payment WHERE enrollment_id = ANY (v_enrollments)
            AND (status NOT IN ('PENDING', 'FAILED') OR paid_at IS NOT NULL OR amount_refunded > 0
                OR deposit_paid_at IS NOT NULL
                OR EXISTS (SELECT 1 FROM public.payment_refunds WHERE payment_id = payment.id)))
        OR EXISTS (SELECT FROM public.monthly_payments
            WHERE enrollment_id = ANY (v_enrollments) AND status IN ('SUCCEEDED', 'REFUNDED', 'PARTIAL'))
        OR EXISTS (SELECT FROM public.checkout_acceptances WHERE user_id = p_profile)
        OR EXISTS (SELECT FROM public.attendance JOIN public.children child ON child.id = child_id WHERE parent_id = p_profile)
        OR EXISTS (SELECT FROM public.activity_attendance JOIN public.children child ON child.id = child_id WHERE parent_id = p_profile)
        OR EXISTS (SELECT FROM public.attendance_accounting JOIN public.children child ON child.id = child_id WHERE parent_id = p_profile)
        OR EXISTS (SELECT FROM public.camp_participation WHERE enrollment_id = ANY (v_enrollments))
        OR EXISTS (SELECT FROM public.competition_podium_results result
            JOIN public.competition_registrations registration ON registration.id = result.registration_id
            WHERE registration.enrollment_id = ANY (v_enrollments));

    SELECT coalesce(array_agg(id), '{}') INTO v_erased FROM public.payments
        WHERE enrollment_id = ANY (v_enrollments) AND (NOT v_keep_account OR id = ANY (v_unpaid));
    IF EXISTS (SELECT 1 FROM public.invoices WHERE payment_id = ANY (v_erased)) THEN
        RAISE EXCEPTION 'O plată are factură. Nu s-a șters nimic.';
    END IF;
    SELECT array_agg(DISTINCT coalesce(gateway_txn_id, 'paymentId:' || id) ORDER BY coalesce(gateway_txn_id, 'paymentId:' || id))
        INTO v_references FROM public.payments WHERE id = ANY (v_erased) AND method = 'CARD';
    IF p_apply AND NOT coalesce(p_verified @> v_references AND p_verified <@ v_references, false) THEN
        RAISE EXCEPTION 'Referințele verificate în Stripe diferă de cele de acum: %. Nu s-a șters nimic.', v_references;
    END IF;

    IF p_apply AND v_keep_account THEN
        DELETE FROM public.payments WHERE id = ANY (v_unpaid);
    ELSIF p_apply THEN
        DELETE FROM auth.users WHERE id = p_profile;
    END IF;
    RETURN jsonb_build_object('applied', p_apply, 'payments', cardinality(v_erased), 'account_deleted', p_apply AND NOT v_keep_account,
        'account_has_other_records', v_keep_account, 'stripe_references', v_references);
END;
$$;

SELECT pg_temp.erase_unpaid_account('PROFILE_ID', false, ARRAY['REFERINTE_VERIFICATE']) AS result;

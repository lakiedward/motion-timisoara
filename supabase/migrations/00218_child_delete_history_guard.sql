CREATE FUNCTION private.child_has_collected_money(p_child_id UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
    SELECT EXISTS (
        SELECT 1 FROM public.enrollments enrollment
        JOIN public.payments payment ON payment.enrollment_id = enrollment.id
        WHERE enrollment.child_id = p_child_id AND (
            (payment.status IN ('SUCCEEDED', 'PARTIAL', 'REFUNDED') AND payment.amount > 0)
            OR payment.amount_refunded > 0
            OR to_jsonb(payment) ->> 'deposit_paid_at' IS NOT NULL
            OR EXISTS (SELECT 1 FROM public.payment_refunds WHERE payment_id = payment.id)
        )
    ) OR EXISTS (
        SELECT 1 FROM public.enrollments enrollment
        JOIN public.monthly_payments payment ON payment.enrollment_id = enrollment.id
        WHERE enrollment.child_id = p_child_id AND payment.status IN ('SUCCEEDED', 'PARTIAL', 'REFUNDED')
    )
$$;
REVOKE ALL ON FUNCTION private.child_has_collected_money(UUID) FROM PUBLIC, anon, authenticated;

CREATE FUNCTION private.child_has_history(p_child_id UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
    SELECT private.child_has_collected_money(p_child_id)
        OR EXISTS (
            SELECT 1 FROM public.enrollments enrollment
            JOIN public.payments payment ON payment.enrollment_id = enrollment.id
            WHERE enrollment.child_id = p_child_id AND payment.method = 'CARD' AND payment.amount > 0
              AND payment.gateway_txn_id IS NOT NULL AND payment.status IN ('PENDING', 'FAILED')
        )
        OR EXISTS (SELECT 1 FROM public.attendance WHERE child_id = p_child_id)
        OR EXISTS (SELECT 1 FROM public.activity_attendance WHERE child_id = p_child_id)
        OR EXISTS (SELECT 1 FROM public.attendance_accounting WHERE child_id = p_child_id)
        OR EXISTS (
            SELECT 1 FROM public.enrollments enrollment
            JOIN public.camp_participation participation ON participation.enrollment_id = enrollment.id
            WHERE enrollment.child_id = p_child_id
        )
        OR EXISTS (
            SELECT 1 FROM public.enrollments enrollment
            JOIN public.competition_registrations registration ON registration.enrollment_id = enrollment.id
            JOIN public.competition_podium_results result ON result.registration_id = registration.id
            WHERE enrollment.child_id = p_child_id
        )
$$;
REVOKE ALL ON FUNCTION private.child_has_history(UUID) FROM PUBLIC, anon, authenticated;

CREATE FUNCTION private.refuse_child_with_history()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
    PERFORM 1 FROM public.enrollments WHERE child_id = OLD.id ORDER BY id FOR UPDATE;
    IF EXISTS (SELECT 1 FROM public.profiles WHERE id = OLD.parent_id) THEN
        IF NOT private.child_has_history(OLD.id) THEN RETURN OLD; END IF;
    ELSIF NOT private.child_has_collected_money(OLD.id) THEN
        RETURN OLD;
    END IF;
    RAISE EXCEPTION 'Copilul are plăți sau prezențe, iar profilul nu se poate șterge direct.'
        USING ERRCODE = '23503', HINT = 'child_has_history';
END;
$$;
REVOKE ALL ON FUNCTION private.refuse_child_with_history() FROM PUBLIC, anon, authenticated;
CREATE TRIGGER child_history_guard BEFORE DELETE ON public.children
    FOR EACH ROW EXECUTE FUNCTION private.refuse_child_with_history();

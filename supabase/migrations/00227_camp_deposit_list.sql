CREATE FUNCTION public.get_camp_deposits(p_camp_id UUID)
RETURNS TABLE (enrollment_id UUID, currency TEXT, collected_amount BIGINT)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
    SELECT enrollment.id, payment.currency, private.collected_amount(payment) - (
        SELECT coalesce(sum(refund.amount), 0)::BIGINT FROM public.payment_refunds refund
        WHERE refund.payment_id = payment.id AND refund.status IN ('pending', 'succeeded', 'requires_action'))
    FROM public.enrollments enrollment
    JOIN public.payments payment ON payment.enrollment_id = enrollment.id AND payment.deposit_amount > 0
    WHERE enrollment.kind = 'CAMP' AND enrollment.entity_id = p_camp_id AND enrollment.status <> 'CANCELLED'
      AND (SELECT private.caller_organizes_camp(p_camp_id))
    ORDER BY enrollment.id
$$;
REVOKE ALL ON FUNCTION public.get_camp_deposits(UUID) FROM PUBLIC, anon, service_role;
GRANT EXECUTE ON FUNCTION public.get_camp_deposits(UUID) TO authenticated;

NOTIFY pgrst, 'reload schema';

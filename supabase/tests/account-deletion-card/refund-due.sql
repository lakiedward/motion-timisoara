BEGIN;
SET LOCAL session_replication_role = replica;
INSERT INTO public.enrollments(id, kind, entity_id, child_id, status)
SELECT public.test_id(5000 + i), 'ACTIVITY', public.test_id(1000), public.test_id(210), 'CANCELLED' FROM generate_series(1, 1105) i;
INSERT INTO public.payments(id, enrollment_id, method, amount, amount_refunded, currency, status, gateway_txn_id,
    created_at, paid_at, refund_required_at)
SELECT public.test_id(7000 + i), public.test_id(5000 + i), 'CARD', 5000,
    CASE i WHEN 3 THEN 2000 WHEN 4 THEN 5000 WHEN 5 THEN 5000 ELSE 0 END, 'RON',
    CASE i WHEN 3 THEN 'PARTIAL' WHEN 4 THEN 'REFUNDED' ELSE 'SUCCEEDED' END, 'cs_due_' || i, moment, moment,
    CASE WHEN i <= 5 THEN moment END
FROM generate_series(1, 1105) i
CROSS JOIN LATERAL (SELECT now() - CASE i WHEN 1 THEN INTERVAL '400 days' WHEN 2 THEN INTERVAL '45 days'
    WHEN 3 THEN INTERVAL '45 days' ELSE INTERVAL '1 day' END AS moment) dated;
SET LOCAL session_replication_role = origin;
DO $$
DECLARE denied BOOLEAN := false;
BEGIN
    ASSERT NOT has_function_privilege('anon', 'public.get_admin_refunds_due()', 'EXECUTE');
    PERFORM set_config('request.jwt.claim.sub', public.test_id(20)::TEXT, true);
    SET LOCAL ROLE authenticated;
    ASSERT (SELECT count(*) > 1000 FROM public.get_admin_payments(now() - INTERVAL '60 days', now()));
    ASSERT (SELECT array_agg(id) FROM public.get_admin_refunds_due()) = ARRAY[public.test_id(7001)]
        || (SELECT array_agg(id ORDER BY id) FROM unnest(ARRAY[public.test_id(7002), public.test_id(7003)]) id);
    ASSERT (SELECT to_jsonb(due) FROM public.get_admin_refunds_due() due WHERE id = public.test_id(7003))
        = (SELECT to_jsonb(paid) FROM public.get_admin_payments(now() - INTERVAL '60 days', now()) paid WHERE id = public.test_id(7003));
    PERFORM set_config('request.jwt.claim.sub', public.test_id(10)::TEXT, true);
    BEGIN
        PERFORM public.get_admin_refunds_due();
    EXCEPTION WHEN insufficient_privilege THEN denied := true;
    END;
    ASSERT denied;
    RESET ROLE;
END $$;
ROLLBACK;

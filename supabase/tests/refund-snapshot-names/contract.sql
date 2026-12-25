BEGIN;
DO $$
DECLARE
    scenario RECORD;
    expected TEXT;
    billing TEXT;
    audited BIGINT;
    totals TEXT;
BEGIN
    SELECT count(*) INTO audited FROM public.audit_logs;
    SELECT string_agg(concat_ws(':', id, amount, status, reason, admin_name), ',' ORDER BY id) INTO totals FROM public.payment_refunds;
    FOR scenario IN SELECT * FROM public.test_cases WHERE i < 6 ORDER BY i LOOP
        expected := '-/' || scenario.kind;
        ASSERT public.test_names(scenario.i) = expected, scenario.label || ' ' || public.test_names(scenario.i);
        ASSERT public.test_delete(scenario.i) = 'anonymized';
        RESET ROLE;
        SELECT billing_name INTO billing FROM public.payments WHERE id = public.test_id(400 + scenario.i);
        ASSERT billing IS NOT DISTINCT FROM scenario.billing, scenario.label;
        ASSERT public.test_names(scenario.i) = expected, scenario.label || ' ' || public.test_names(scenario.i);
        SET LOCAL ROLE service_role;
        PERFORM public.test_refund(scenario.i);
        RESET ROLE;
        ASSERT public.test_names(scenario.i) = expected || ',' || expected, scenario.label || ' ' || public.test_names(scenario.i);
    END LOOP;
    ASSERT public.test_names(8) = '-/CAMP', public.test_names(8);
    ASSERT (SELECT count(*) = audited + 3 FROM public.audit_logs), 'Clearing names must not write refund audit rows';
    ASSERT (SELECT payer_snapshot = 'Antrenor Unu' AND description_snapshot = 'Abonament · COACH'
        FROM public.payment_refunds WHERE subscription_invoice_id IS NOT NULL);
    ASSERT totals = (SELECT string_agg(concat_ws(':', id, amount, status, reason, admin_name), ',' ORDER BY id)
        FROM public.payment_refunds WHERE totals LIKE '%' || id || '%');
END $$;
ROLLBACK;

BEGIN;
DELETE FROM public.payments WHERE id = public.test_id(406);
DO $$ BEGIN
    ASSERT (SELECT payment_id IS NULL AND payer_snapshot IS NULL AND description_snapshot = 'COURSE' AND amount = 1000
        FROM public.payment_refunds WHERE id = public.test_id(606));
    UPDATE public.profiles SET deleted_at = now() WHERE id = public.test_id(20);
    ASSERT (SELECT bool_and(admin_name IS NULL) AND count(*) FILTER (WHERE admin_user_id = public.test_id(20)) > 0
        FROM public.payment_refunds), 'The name of a deleted organizer stays';
    ASSERT NOT has_function_privilege('authenticated', 'private.refund_snapshot_names()', 'EXECUTE');
    ASSERT NOT has_function_privilege('authenticated', 'private.clear_deleted_admin_refund_name()', 'EXECUTE');
END $$;
ROLLBACK;

BEGIN;
DO $$ BEGIN
    ASSERT (SELECT count(*) > 0 FROM public.payment_refunds WHERE admin_name = 'Părinte 20');
    DELETE FROM auth.users WHERE id = public.test_id(20);
    ASSERT (SELECT count(*) > 0 AND bool_and(admin_user_id IS NULL AND admin_name IS NULL) FROM public.payment_refunds),
        'The name of a removed admin stays';
    ASSERT (SELECT payer_snapshot = 'Antrenor Unu' FROM public.payment_refunds WHERE subscription_invoice_id IS NOT NULL);
END $$;
ROLLBACK;

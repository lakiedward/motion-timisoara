BEGIN;
ALTER VIEW vault.decrypted_secrets RENAME TO original_secrets;
CREATE VIEW vault.decrypted_secrets AS SELECT 'service_role_key'::TEXT AS name, 'local-test-only'::TEXT AS decrypted_secret;
DO $$
DECLARE i INT; refund public.payment_refunds; calls BIGINT;
BEGIN
    ASSERT (SELECT count(*) = 1 FROM cron.job WHERE jobname = 'release-deleted-payments');
    FOR i IN 1..7 LOOP
        SELECT count(*) INTO calls FROM net.http_request_queue WHERE url LIKE '%/release-deleted-payments';
        SET LOCAL ROLE authenticated;
        ASSERT public.test_delete(i) = 'anonymized';
        RESET ROLE;
        ASSERT public.test_state(i) = 'CANCELLED:PENDING:closing:0', public.test_state(i);
        ASSERT i < 6 OR public.test_competition_kept(i);
        SET CONSTRAINTS ALL IMMEDIATE;
        SET CONSTRAINTS ALL DEFERRED;
        ASSERT (SELECT count(*) = calls + 1 FROM net.http_request_queue WHERE url LIKE '%/release-deleted-payments');
        ASSERT (SELECT billing_name IS NULL AND billing_email IS NULL AND client_secret IS NULL
            FROM public.payments WHERE id = public.test_id(400 + i));
        ASSERT (SELECT params = '{"amount":5000}' FROM public.payment_intent_requests WHERE id = public.test_id(400 + i));
        ASSERT (SELECT name = 'Cont șters' AND phone IS NULL FROM public.profiles WHERE id = public.test_id(i));
        SET LOCAL ROLE service_role;
        ASSERT public.test_stripe(i, 'FAILED') ->> 'changed' = 'false';
        ASSERT public.test_state(i) = 'CANCELLED:FAILED:closing:0', public.test_state(i);
        ASSERT public.test_stripe(i) = jsonb_build_object('changed', false, 'status', 'SUCCEEDED',
            'enrollmentId', public.test_id(300 + i), 'sessionsAdded', 0);
        ASSERT public.test_state(i) = 'CANCELLED:SUCCEEDED:paid:refund:0', public.test_state(i);
        ASSERT public.test_stripe(i) ->> 'changed' = 'false';
        ASSERT public.finish_payment_release('cs_test_' || i) = 0;
        ASSERT public.test_state(i) = 'CANCELLED:SUCCEEDED:paid:refund:0', public.test_state(i);
        refund := public.begin_payment_refund('PAYMENT', public.test_id(400 + i), 5000, 'Cont șters', public.test_id(20), true);
        ASSERT refund.payer_snapshot IS DISTINCT FROM 'Nume ' || i;
        RESET ROLE;
        PERFORM set_config('request.jwt.claim.sub', public.test_id(20)::TEXT, true);
        SET LOCAL ROLE authenticated;
        ASSERT (SELECT refund_required_at IS NOT NULL FROM public.payments WHERE id = public.test_id(400 + i));
        ASSERT EXISTS (SELECT 1 FROM public.get_admin_payments(now() - INTERVAL '1 day', now() + INTERVAL '1 day')
            WHERE id = public.test_id(400 + i) AND status = 'SUCCEEDED' AND enrollment_status = 'CANCELLED');
        RESET ROLE;
    END LOOP;
END $$;
ROLLBACK;

BEGIN;
DO $$
DECLARE i INT;
BEGIN
    FOR i IN 1..7 LOOP
        SET LOCAL ROLE service_role;
        ASSERT public.test_stripe(i) ->> 'changed' = 'true';
        ASSERT public.test_state(i) LIKE 'ACTIVE:SUCCEEDED:paid:%', public.test_state(i);
        SET LOCAL ROLE authenticated;
        ASSERT public.test_delete(i) = 'anonymized';
        SET LOCAL ROLE service_role;
        ASSERT public.test_stripe(i) ->> 'changed' = 'false';
        ASSERT public.test_state(i) LIKE 'CANCELLED:SUCCEEDED:paid:%' AND public.test_state(i) NOT LIKE '%refund%', public.test_state(i);
        RESET ROLE;
    END LOOP;
END $$;
ROLLBACK;

BEGIN;
DO $$
BEGIN
    SET LOCAL ROLE authenticated;
    ASSERT public.test_delete(10) = 'deleted' AND public.test_delete(11) = 'deleted' AND public.test_delete(19) = 'deleted';
    ASSERT public.test_delete(12) = 'anonymized' AND public.test_delete(13) = 'anonymized';
    ASSERT public.test_delete(14) = 'anonymized' AND public.test_delete(15) = 'anonymized';
    ASSERT NOT has_function_privilege('public.finish_payment_release(text)', 'EXECUTE');
    RESET ROLE;
    ASSERT public.test_state(10) IS NULL AND public.test_state(11) IS NULL;
    ASSERT public.test_state(12) = 'CANCELLED:FAILED:closing:0', public.test_state(12);
    FOR i IN 14..15 LOOP
        ASSERT public.test_state(i) = 'CANCELLED:FAILED:closing:0', public.test_state(i);
        ASSERT public.test_competition_kept(i);
    END LOOP;
    SET CONSTRAINTS ALL IMMEDIATE;
    ASSERT (SELECT count(*) = 0 FROM public.payments WHERE release_confirmed_at IS NOT NULL);
    SET LOCAL ROLE service_role;
    ASSERT public.finish_payment_release('cs_test_12') = 1 AND public.finish_payment_release('cs_test_12') = 0;
    ASSERT public.finish_payment_release('cs_test_13') = 1;
    ASSERT public.test_state(13) = 'CANCELLED:FAILED:0', public.test_state(13);
    ASSERT (SELECT release_confirmed_at = now() FROM public.payments WHERE id = public.test_id(413));
    PERFORM public.test_stripe(13);
    ASSERT public.test_state(13) = 'CANCELLED:SUCCEEDED:paid:refund:0', public.test_state(13);
    ASSERT (SELECT release_confirmed_at IS NULL FROM public.payments WHERE id = public.test_id(413));
END $$;
ROLLBACK;

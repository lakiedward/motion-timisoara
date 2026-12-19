BEGIN;
CREATE FUNCTION public.test_deposits(actor INT, camp INT) RETURNS JSONB LANGUAGE plpgsql AS $$
BEGIN
    PERFORM set_config('request.jwt.claim.sub', coalesce(public.test_id(actor)::TEXT, ''), true);
    RETURN (SELECT coalesce(jsonb_object_agg(enrollment_id, currency || ':' || collected_amount), '{}')
        FROM public.get_camp_deposits(public.test_id(camp)));
END $$;
SET LOCAL session_replication_role = replica;
INSERT INTO auth.users(id, email) SELECT public.test_id(i), i || '@local.test' FROM unnest(ARRAY[31, 32, 33]) i;
INSERT INTO public.profiles(id, email, name, role, enabled)
SELECT public.test_id(i), i || '@local.test', 'Antrenor', 'COACH', true FROM unnest(ARRAY[31, 32, 33]) i;
INSERT INTO public.coach_profiles(id, user_id) SELECT public.test_id(i + 10), public.test_id(i) FROM unnest(ARRAY[31, 32, 33]) i;
INSERT INTO public.camp_coaches(camp_id, coach_profile_id, status)
SELECT public.test_id(camp), public.test_id(coach), status
FROM unnest(ARRAY[21, 22]) camp, (VALUES (41, 'accepted'), (42, 'invited')) invited(coach, status);
UPDATE public.payments SET deposit_amount = 0 WHERE id IN (public.test_id(311), public.test_id(312));
SET LOCAL session_replication_role = origin;

SET LOCAL ROLE authenticated;
DO $$ BEGIN
    FOR i IN 3..10 LOOP
        PERFORM public.test_collect(i, 'DEPOSIT');
        IF i IN (5, 6, 7, 8) THEN PERFORM public.test_collect(i, 'BALANCE'); END IF;
    END LOOP;
    PERFORM public.test_cancel(9, 1);
    PERFORM public.test_cancel(10, 1);
END $$;
RESET ROLE;
SET LOCAL ROLE service_role;
DO $$ BEGIN
    PERFORM public.test_refund(7, 5000, false);
    PERFORM public.test_refund(8, 5000, false);
END $$;
RESET ROLE;
SET LOCAL session_replication_role = replica;
UPDATE public.payments SET paid_at = now() - INTERVAL '91 days', deposit_paid_at = now() - INTERVAL '91 days',
    created_at = now() - INTERVAL '91 days', updated_at = now() - INTERVAL '91 days'
    WHERE id IN (public.test_id(305), public.test_id(306));
INSERT INTO public.payment_refunds(payment_id, method, amount, reason, status, origin)
SELECT public.test_id(300 + i), 'CASH', amount, 'Test', status, 'ADMIN'
FROM unnest(ARRAY[7, 8]) i, (VALUES (1000, 'requires_action'), (700, 'failed')) refund(amount, status);
SET LOCAL session_replication_role = origin;

SET LOCAL ROLE authenticated;
DO $$
DECLARE
    expected JSONB;
    result JSONB;
    actor INT;
    camp INT;
    i INT;
BEGIN
    FOR side IN 0..1 LOOP
        actor := 3 - side;
        camp := 21 + side;
        SELECT jsonb_object_agg(public.test_id(200 + number - side), 'RON:' || amount) INTO expected
            FROM (VALUES (2, 0), (4, 3000), (6, 12000), (8, 6000)) entry(number, amount);
        ASSERT public.test_deposits(actor, camp) = expected, public.test_deposits(actor, camp)::TEXT;
        ASSERT NOT EXISTS (SELECT 1 FROM public.get_cash_payments() WHERE payment_id = public.test_id(306 - side)),
            'The old payment is expected to be hidden from the cash list';
        FOREACH i IN ARRAY ARRAY[1, 4, 5 - actor, 31, 32, 33, 99] LOOP
            ASSERT public.test_deposits(i, camp) = '{}', format('Account %s sees the deposits of camp %s', i, camp);
        END LOOP;
        FOREACH i IN ARRAY ARRAY[2 - side, 4 - side, 6 - side, 8 - side] LOOP
            result := public.test_cancel(i, actor, 'Vreme rea');
            ASSERT 'RON:' || (result ->> 'owed') = expected ->> public.test_id(200 + i)::TEXT, format('%s: %s', i, result);
        END LOOP;
        ASSERT public.test_deposits(actor, camp) = '{}';
    END LOOP;
    ASSERT public.test_deposits(3, 98) = '{}';
END $$;
RESET ROLE;
DO $$ BEGIN
    ASSERT NOT has_function_privilege('anon', 'public.get_camp_deposits(uuid)', 'EXECUTE')
        AND NOT has_function_privilege('service_role', 'public.get_camp_deposits(uuid)', 'EXECUTE');
END $$;
ROLLBACK;

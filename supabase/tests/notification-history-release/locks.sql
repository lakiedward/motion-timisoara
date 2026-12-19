ALTER TABLE auth.users ADD COLUMN IF NOT EXISTS phone TEXT;
CREATE FUNCTION public.test_id(i INT) RETURNS UUID LANGUAGE sql IMMUTABLE AS $$ SELECT md5(i::TEXT)::UUID $$;
SET session_replication_role = replica;
INSERT INTO auth.users(id, email) SELECT public.test_id(i), 'p' || i || '@local.test' FROM generate_series(1, 20) i;
INSERT INTO public.profiles(id, email, name, role, enabled)
SELECT public.test_id(i), 'p' || i || '@local.test', 'Nume ' || i, CASE i WHEN 20 THEN 'ADMIN' ELSE 'PARENT' END, true
FROM generate_series(1, 20) i;
INSERT INTO public.children(id, parent_id, name, birth_date)
SELECT public.test_id(100 + i), public.test_id(i), 'Copil ' || i, DATE '2016-05-17' FROM generate_series(1, 8) i;
INSERT INTO public.camps(id, slug, title, period_start, period_end, price, capacity, allow_cash, coach_id)
VALUES (public.test_id(50), 'tabara', 'Tabără', CURRENT_DATE + 10, CURRENT_DATE + 15, 50, 20, true, public.test_id(20));
INSERT INTO public.enrollments(id, kind, entity_id, child_id, status, purchased_sessions, remaining_sessions)
SELECT public.test_id(200 + i), (ARRAY['COURSE', 'ACTIVITY', 'ACTIVITY', 'CAMP'])[1 + i % 4], public.test_id(50),
    public.test_id(100 + i), CASE i % 4 WHEN 0 THEN 'ACTIVE' ELSE 'PENDING' END,
    CASE i % 4 WHEN 0 THEN 10 ELSE 0 END, CASE i % 4 WHEN 0 THEN 3 ELSE 0 END
FROM generate_series(1, 8) i;
INSERT INTO public.payments(id, enrollment_id, method, amount, currency, status, gateway_txn_id, deposit_amount, deposit_paid_at,
    pricing_snapshot)
SELECT public.test_id(300 + i), public.test_id(200 + i), CASE i % 4 WHEN 1 THEN 'CARD' ELSE 'CASH' END, 5000, 'RON',
    CASE i % 4 WHEN 0 THEN 'SUCCEEDED' ELSE 'PENDING' END, CASE i % 4 WHEN 1 THEN 'cs_test_' || i END,
    CASE i % 4 WHEN 3 THEN 1000 ELSE 0 END, CASE i % 4 WHEN 3 THEN now() END,
    CASE i % 4 WHEN 3 THEN jsonb_build_object('schemaVersion', 1, 'kind', 'CAMP', 'entityId', public.test_id(50),
        'childId', public.test_id(100 + i), 'sourceUnitAmount', 5000, 'sourceCurrency', 'RON', 'quantity', 1,
        'eurRonRateMicros', NULL, 'amount', 5000, 'currency', 'RON', 'priceVersion', repeat('a', 64)) END
FROM generate_series(1, 8) i;
INSERT INTO public.children(id, parent_id, name, birth_date)
SELECT public.test_id(100 + i), public.test_id(i), 'Copil ' || i, DATE '2016-05-17' FROM generate_series(9, 12) i;
INSERT INTO public.enrollments(id, kind, entity_id, child_id, status)
SELECT public.test_id(200 + i), 'ACTIVITY', public.test_id(50), public.test_id(100 + i), 'ACTIVE' FROM generate_series(9, 12) i;
INSERT INTO public.payments(id, enrollment_id, method, amount, currency, status, paid_at)
SELECT public.test_id(300 + i), public.test_id(200 + i), 'CASH', 5000, 'RON', 'SUCCEEDED', now() FROM generate_series(9, 12) i;
SET session_replication_role = origin;

CREATE FUNCTION public.test_write(i INT) RETURNS VOID LANGUAGE plpgsql AS $$
BEGIN
    IF i > 8 THEN
        PERFORM public.begin_payment_refund('PAYMENT', public.test_id(300 + i), 5000, 'Motiv test', public.test_id(20), i % 2 = 0);
        RETURN;
    END IF;
    CASE i % 4
    WHEN 0 THEN
        UPDATE public.enrollments SET remaining_sessions = remaining_sessions - 1 WHERE id = public.test_id(200 + i);
    WHEN 3 THEN
        PERFORM set_config('request.jwt.claim.sub', public.test_id(20)::TEXT, true);
        PERFORM public.confirm_camp_installment(public.test_id(300 + i), 'BALANCE');
    ELSE
        PERFORM public.apply_enrollment_payment_result(public.test_id(300 + i), 'SUCCEEDED', 5000, 'RON',
            CASE i % 4 WHEN 1 THEN 'CARD' ELSE 'CASH' END, CASE i % 4 WHEN 1 THEN 'cs_test_' || i END);
    END CASE;
END;
$$;

ALTER TABLE auth.users ADD COLUMN IF NOT EXISTS phone TEXT;
CREATE FUNCTION public.test_id(i INT) RETURNS UUID LANGUAGE sql IMMUTABLE AS $$ SELECT md5(i::TEXT)::UUID $$;
CREATE TABLE public.test_cases (i INT PRIMARY KEY, kind TEXT, adult BOOLEAN, method TEXT, status TEXT, billing TEXT, label TEXT);
INSERT INTO public.test_cases VALUES
    (1, 'COURSE', false, 'CASH', 'SUCCEEDED', NULL, 'cash'),
    (2, 'ACTIVITY', false, 'CARD', 'SUCCEEDED', NULL, 'card without billing name'),
    (3, 'CAMP', false, 'CARD', 'SUCCEEDED', 'Plătitor Factură', 'card with billing name'),
    (4, 'CAMP', true, 'CASH', 'SUCCEEDED', NULL, 'adult'),
    (5, 'COMPETITION', false, 'CASH', 'SUCCEEDED', NULL, 'competition'),
    (6, 'COURSE', false, 'CASH', 'PENDING', 'Plătitor Factură', 'never collected'),
    (7, 'CAMP', false, 'CASH', 'SUCCEEDED', NULL, 'already deleted'),
    (8, 'CAMP', false, 'CASH', 'SUCCEEDED', NULL, 'other account'),
    (9, 'CAMP', false, 'CASH', 'SUCCEEDED', NULL, 'refund first'),
    (10, 'CAMP', false, 'CASH', 'SUCCEEDED', NULL, 'deletion first'),
    (11, 'CAMP', false, 'CARD', 'SUCCEEDED', NULL, 'Stripe confirms during deletion'),
    (12, 'CAMP', false, 'CARD', 'SUCCEEDED', NULL, 'deletion during Stripe confirmation');
SET session_replication_role = replica;
INSERT INTO auth.users(id, email) SELECT public.test_id(i), 'p' || i || '@local.test' FROM generate_series(1, 20) i;
INSERT INTO public.profiles(id, email, name, role, enabled)
SELECT public.test_id(i), 'p' || i || '@local.test', 'Părinte ' || i, CASE i WHEN 20 THEN 'ADMIN' ELSE 'PARENT' END, true
FROM generate_series(1, 20) i;
INSERT INTO public.children(id, parent_id, name, birth_date)
SELECT public.test_id(200 + i), public.test_id(i), 'Copil ' || i, DATE '2016-05-17' FROM public.test_cases WHERE NOT adult;
INSERT INTO public.enrollments(id, kind, entity_id, child_id, adult_profile_id, status)
SELECT public.test_id(300 + i), kind, public.test_id(1000), CASE WHEN NOT adult THEN public.test_id(200 + i) END,
    CASE WHEN adult THEN public.test_id(i) END, 'ACTIVE' FROM public.test_cases;
INSERT INTO public.payments(id, enrollment_id, method, amount, currency, status, billing_name, gateway_txn_id)
SELECT public.test_id(400 + i), public.test_id(300 + i), method, 5000, 'RON', status, billing,
    CASE method WHEN 'CARD' THEN 'cs_test_' || i END FROM public.test_cases;
INSERT INTO public.subscription_invoices(id, subscriber_type, plan_code, amount, currency, status, stripe_invoice_id, stripe_payment_intent_id, subscriber_name)
VALUES (public.test_id(500), 'COACH', 'COACH', 5000, 'RON', 'PAID', 'in_test1', 'pi_test1', 'Antrenor Unu');
SET session_replication_role = origin;

CREATE FUNCTION public.test_refund(i INT) RETURNS VOID LANGUAGE sql AS $$
    SELECT public.begin_payment_refund('PAYMENT', public.test_id(400 + i), 1000, 'Renunțare', public.test_id(20), false)
$$;
CREATE FUNCTION public.test_settle(i INT) RETURNS VOID LANGUAGE sql AS $$
    SELECT public.record_stripe_refund('re_test' || i, NULL, NULL, id, amount, 'RON', 'succeeded', NULL)
    FROM public.payment_refunds WHERE payment_id = public.test_id(400 + i)
$$;
CREATE FUNCTION public.test_delete(i INT) RETURNS TEXT LANGUAGE plpgsql AS $$
BEGIN
    PERFORM set_config('request.jwt.claim.sub', public.test_id(i)::TEXT, true);
    SET LOCAL ROLE authenticated;
    RETURN public.delete_my_account() ->> 'mode';
END $$;
CREATE FUNCTION public.test_names(i INT) RETURNS TEXT LANGUAGE sql SECURITY DEFINER AS $$
    SELECT string_agg(coalesce(payer_snapshot, '-') || '/' || coalesce(description_snapshot, '-'), ',' ORDER BY created_at, id)
    FROM public.payment_refunds WHERE payment_id = public.test_id(400 + i)
$$;
DO $$ BEGIN PERFORM public.test_refund(i) FROM public.test_cases WHERE status = 'SUCCEEDED' AND i < 9; END $$;
DO $$ BEGIN PERFORM public.begin_payment_refund('SUBSCRIPTION_INVOICE', public.test_id(500), 1000, 'Renunțare', public.test_id(20), false); END $$;
DO $$ BEGIN PERFORM public.begin_payment_refund('PAYMENT', public.test_id(400 + i), 5000, 'Renunțare', public.test_id(20), true)
    FROM generate_series(11, 12) i; END $$;
INSERT INTO public.payment_refunds(id, payment_id, method, amount, reason, status, origin, payer_snapshot, description_snapshot)
VALUES (public.test_id(606), public.test_id(406), 'CASH', 1000, 'Avans', 'succeeded', 'ADMIN', 'Plătitor Factură', 'COURSE · Copil 6');

ALTER TABLE auth.users ADD COLUMN IF NOT EXISTS phone TEXT;
CREATE FUNCTION public.test_id(i INT) RETURNS UUID LANGUAGE sql IMMUTABLE AS $$ SELECT md5(i::TEXT)::UUID $$;
CREATE TABLE public.test_reasons (i INT PRIMARY KEY, enrollment INT, reason TEXT, hit BOOLEAN);
SET session_replication_role = replica;
INSERT INTO auth.users(id, email) SELECT public.test_id(i), 'p' || i || '@local.test' FROM generate_series(1, 20) i;
INSERT INTO public.profiles(id, email, name, role, enabled)
SELECT public.test_id(i), 'p' || i || '@local.test', CASE i WHEN 1 THEN 'Ștefania Pop-Ionescu' WHEN 2 THEN 'Radu Bo'
    WHEN 3 THEN 'Organizator Vlad' ELSE 'Cont ' || i END, CASE i WHEN 20 THEN 'ADMIN' WHEN 3 THEN 'COACH' ELSE 'PARENT' END, true
FROM generate_series(1, 20) i;
INSERT INTO public.children(id, parent_id, name, birth_date) VALUES
    (public.test_id(101), public.test_id(1), 'Vlad', '2016-05-17'),
    (public.test_id(102), public.test_id(1), 'Măriuca', '2017-05-17'),
    (public.test_id(103), public.test_id(1), 'Copil șters', '2017-01-01'),
    (public.test_id(104), public.test_id(4), 'Vlad', '2016-05-17');
INSERT INTO public.children(id, parent_id, name, birth_date)
SELECT public.test_id(100 + i), public.test_id(i), 'Mara', '2016-05-17' FROM generate_series(5, 14) i;
INSERT INTO public.children(id, parent_id, name, birth_date)
SELECT public.test_id(150 + i), public.test_id(i), 'Mara', '2016-05-17' FROM generate_series(12, 14) i;
INSERT INTO public.enrollments(id, kind, entity_id, child_id, adult_profile_id, status)
SELECT public.test_id(200 + i), 'CAMP', public.test_id(1000), CASE WHEN i <> 2 THEN public.test_id(100 + i) END,
    CASE WHEN i = 2 THEN public.test_id(2) END, CASE i WHEN 3 THEN 'CANCELLED' ELSE 'ACTIVE' END FROM generate_series(1, 14) i;
UPDATE public.enrollments SET child_id = public.test_id(101) WHERE id = public.test_id(201);
INSERT INTO public.enrollments(id, kind, entity_id, child_id, status)
SELECT public.test_id(250 + i), 'CAMP', public.test_id(1000), public.test_id(150 + i), 'ACTIVE' FROM generate_series(12, 14) i;
INSERT INTO public.enrollments(id, kind, entity_id, child_id, status)
VALUES (public.test_id(215), 'CAMP', public.test_id(1001), public.test_id(102), 'ACTIVE');
INSERT INTO public.payments(id, enrollment_id, method, amount, currency, status, gateway_txn_id)
SELECT public.test_id(300 + i), public.test_id(200 + i), CASE WHEN i IN (9, 10, 11, 12, 13, 14, 62, 63, 64) THEN 'CARD' ELSE 'CASH' END,
    5000, 'RON', 'SUCCEEDED', CASE WHEN i IN (9, 10, 11, 12, 13, 14, 62, 63, 64) THEN 'cs_test_' || i % 50 END
FROM unnest(ARRAY[1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 62, 63, 64]) i;
INSERT INTO public.test_reasons VALUES
    (1, 1, 'Vlad s-a retras', true), (2, 1, 'Retragere MARIUCA', true), (3, 15, 'cerere stefania', true),
    (4, 15, 'Familia Ionescu, bolnavi', true), (5, 1, 'Vladimir a anulat', false), (6, 1, 'Vreme rea', false),
    (7, 3, 'Copil bolnav', false), (8, 3, 'Frate cu Vlad', true), (9, 2, 'Bo a renunțat', false),
    (10, 2, 'Radu a renunțat', true), (11, 4, 'Vlad s-a retras', false),
    (12, 1, 'Motiv șters odată cu profilul copilului.', false);
INSERT INTO public.payment_refunds(id, payment_id, method, amount, reason, status, origin, admin_user_id)
SELECT public.test_id(400 + i), public.test_id(300 + enrollment), 'CASH', 100, reason, 'succeeded', 'ADMIN', public.test_id(20)
FROM public.test_reasons;
SET session_replication_role = origin;

CREATE FUNCTION public.test_delete(i INT) RETURNS TEXT LANGUAGE plpgsql AS $$
BEGIN
    PERFORM set_config('request.jwt.claim.sub', public.test_id(i)::TEXT, true);
    SET LOCAL ROLE authenticated;
    RETURN public.delete_my_account() ->> 'mode';
END $$;
CREATE FUNCTION public.test_refund(i INT, reason TEXT) RETURNS VOID LANGUAGE sql AS $$
    SELECT public.begin_payment_refund('PAYMENT', public.test_id(300 + i), 5000, reason, public.test_id(20), true)
$$;
CREATE FUNCTION public.test_settle(i INT) RETURNS VOID LANGUAGE sql AS $$
    SELECT public.record_stripe_refund('re_test' || i, NULL, NULL, id, amount, 'RON', 'succeeded', NULL)
    FROM public.payment_refunds WHERE payment_id = public.test_id(300 + i)
$$;

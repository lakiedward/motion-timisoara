ALTER TABLE auth.users ADD COLUMN IF NOT EXISTS phone TEXT;
CREATE FUNCTION public.test_id(i INT) RETURNS UUID LANGUAGE sql IMMUTABLE AS $$ SELECT md5(i::TEXT)::UUID $$;
CREATE TABLE public.test_cases (i INT PRIMARY KEY, kind TEXT NOT NULL, adult BOOLEAN NOT NULL, snapshot JSONB);
INSERT INTO public.test_cases VALUES
    (1, 'COURSE', false, '{"schemaVersion":1,"sourceUnitAmount":500,"sourceCurrency":"RON","quantity":10,"eurRonRateMicros":null}'),
    (2, 'COURSE', false, '{"schemaVersion":3,"validity":"CALENDAR_MONTH","sourcePackageAmount":5000,"sourceCurrency":"RON","quantity":8,"eurRonRateMicros":null}'),
    (3, 'ACTIVITY', false, NULL), (4, 'CAMP', false, NULL), (5, 'CAMP', true, NULL),
    (6, 'COMPETITION', false, NULL), (7, 'COMPETITION', true, NULL),
    (14, 'COMPETITION', true, NULL), (15, 'COMPETITION', false, NULL);
UPDATE public.test_cases SET snapshot = snapshot || jsonb_build_object('kind', kind, 'entityId', public.test_id(1000),
    'childId', public.test_id(200 + i), 'amount', 5000, 'currency', 'RON', 'priceVersion', repeat('a', 64))
    || CASE i WHEN 2 THEN jsonb_build_object('packageId', public.test_id(1001),
        'validMonth', to_char(now() AT TIME ZONE 'Europe/Bucharest', 'YYYY-MM')) ELSE '{}' END
    WHERE snapshot IS NOT NULL;
UPDATE public.test_cases SET snapshot = CASE WHEN adult
        THEN jsonb_build_object('childId', NULL, 'adultProfileId', public.test_id(i), 'adultBirthDate', '1983-04-19')
        ELSE jsonb_build_object('childId', public.test_id(200 + i)) END
    || jsonb_build_object('schemaVersion', 2, 'kind', kind, 'entityId', public.test_id(1000),
        'categoryId', public.test_id(1002), 'routeId', public.test_id(1003), 'gpxStoragePath', NULL,
        'sourceUnitAmount', 5000, 'sourceCurrency', 'RON', 'quantity', 1, 'eurRonRateMicros', NULL,
        'amount', 5000, 'currency', 'RON', 'priceVersion', CASE WHEN adult
            THEN public.competition_price_version(public.test_id(1000), public.test_id(i), DATE '1983-04-19',
                public.test_id(1002), public.test_id(1003), NULL, 5000)
            ELSE public.competition_price_version(public.test_id(1000), public.test_id(200 + i),
                public.test_id(1002), public.test_id(1003), NULL, 5000) END)
    WHERE kind = 'COMPETITION';

SET session_replication_role = replica;
INSERT INTO auth.users(id, email) SELECT public.test_id(i), 'p' || i || '@local.test' FROM generate_series(1, 20) i;
INSERT INTO public.profiles(id, email, name, role, enabled)
SELECT public.test_id(i), 'p' || i || '@local.test', 'Nume ' || i, CASE i WHEN 20 THEN 'ADMIN' ELSE 'PARENT' END, true
FROM generate_series(1, 20) i;
INSERT INTO public.children(id, parent_id, name, birth_date)
SELECT public.test_id(200 + i), public.test_id(i), 'Copil ' || i, DATE '2016-05-17' FROM generate_series(1, 20) i;
INSERT INTO public.enrollments(id, kind, entity_id, child_id, adult_profile_id, status)
SELECT public.test_id(300 + i), kind, public.test_id(1000), CASE WHEN NOT adult THEN public.test_id(200 + i) END,
    CASE WHEN adult THEN public.test_id(i) END, 'PENDING' FROM public.test_cases;
INSERT INTO public.payments(id, enrollment_id, method, amount, currency, status, gateway_txn_id, client_secret,
    billing_name, billing_email, pricing_snapshot)
SELECT public.test_id(400 + i), public.test_id(300 + i), 'CARD', 5000, 'RON', 'PENDING', 'cs_test_' || i, 'secret',
    'Plătitor', 'p@local.test', snapshot FROM public.test_cases;
UPDATE public.payments SET status = 'FAILED' WHERE id IN (public.test_id(414), public.test_id(415));
INSERT INTO public.clubs(id, name, owner_user_id, approved_at)
VALUES (public.test_id(1004), 'Club', public.test_id(20), now());
INSERT INTO public.competitions(id, title, slug, description, club_id, start_at, end_at,
    registration_deadline_at, location_text, allow_cash)
VALUES (public.test_id(1000), 'Concurs', 'concurs', 'Descriere', public.test_id(1004),
    now() + INTERVAL '2 days', now() + INTERVAL '3 days', now() + INTERVAL '1 day', 'Timișoara', true);
INSERT INTO public.competition_routes(id, competition_id, name, description)
VALUES (public.test_id(1003), public.test_id(1000), 'Traseu', 'Descriere');
INSERT INTO public.competition_age_categories(id, competition_id, route_id, name, age_from, age_to, price_bani)
VALUES (public.test_id(1002), public.test_id(1000), public.test_id(1003), 'Deschis', 5, 99, 5000);
INSERT INTO public.competition_registrations(enrollment_id, competition_id, category_id, route_id,
    category_name_snapshot, route_name_snapshot, adult_profile_id, adult_birth_date, age_at_registration, accepted_price_bani)
SELECT public.test_id(300 + i), public.test_id(1000), public.test_id(1002), public.test_id(1003), 'Deschis', 'Traseu',
    CASE WHEN adult THEN public.test_id(i) END, CASE WHEN adult THEN DATE '1983-04-19' END,
    CASE WHEN adult THEN 43 ELSE 10 END, 5000
FROM public.test_cases WHERE kind = 'COMPETITION';
INSERT INTO public.payment_intent_requests(id, params)
SELECT public.test_id(400 + i), '{"amount":5000,"receipt_email":"p@local.test"}' FROM public.test_cases;
INSERT INTO public.enrollments(id, kind, entity_id, child_id, status) VALUES
    (public.test_id(310), 'COURSE', public.test_id(1000), public.test_id(210), 'PENDING'),
    (public.test_id(311), 'COURSE', public.test_id(1000), public.test_id(211), 'PENDING'),
    (public.test_id(312), 'ACTIVITY', public.test_id(1000), public.test_id(212), 'PENDING'),
    (public.test_id(313), 'ACTIVITY', public.test_id(1000), public.test_id(213), 'PENDING');
INSERT INTO public.payments(id, enrollment_id, method, amount, currency, status, gateway_txn_id) VALUES
    (public.test_id(410), public.test_id(310), 'CASH', 5000, 'RON', 'PENDING', NULL),
    (public.test_id(411), public.test_id(311), 'CARD', 5000, 'RON', 'PENDING', NULL),
    (public.test_id(412), public.test_id(312), 'CARD', 5000, 'RON', 'FAILED', 'cs_test_12'),
    (public.test_id(413), public.test_id(313), 'CARD', 5000, 'RON', 'PENDING', 'cs_test_13');
SET session_replication_role = origin;

CREATE FUNCTION public.test_delete(i INT) RETURNS TEXT LANGUAGE plpgsql AS $$
BEGIN
    PERFORM set_config('request.jwt.claim.sub', public.test_id(i)::TEXT, true);
    RETURN public.delete_my_account() ->> 'mode';
END $$;
CREATE FUNCTION public.test_stripe(i INT, result TEXT DEFAULT 'SUCCEEDED') RETURNS JSONB LANGUAGE sql AS $$
    SELECT public.apply_enrollment_payment_result(public.test_id(400 + i), result, 5000, 'RON', 'CARD', 'cs_test_' || i)
$$;
CREATE FUNCTION public.test_competition_kept(i INT) RETURNS BOOLEAN LANGUAGE sql SECURITY DEFINER AS $$
    SELECT registration.adult_birth_date IS NULL AND NOT payment.pricing_snapshot ? 'adultBirthDate'
        AND public.valid_enrollment_price_snapshot(payment.pricing_snapshot, payment.amount, payment.currency)
    FROM public.competition_registrations registration JOIN public.payments payment USING (enrollment_id)
    WHERE payment.id = public.test_id(400 + i)
$$;
CREATE FUNCTION public.test_state(i INT) RETURNS TEXT LANGUAGE sql SECURITY DEFINER AS $$
    SELECT concat_ws(':', enrollment.status, payment.status, CASE WHEN payment.paid_at IS NOT NULL THEN 'paid' END,
        CASE WHEN to_jsonb(payment) ->> 'release_requested_at' IS NOT NULL THEN 'closing' END,
        CASE WHEN to_jsonb(payment) ->> 'refund_required_at' IS NOT NULL THEN 'refund' END,
        enrollment.purchased_sessions + (SELECT count(*) FROM public.enrollment_monthly_packages WHERE enrollment_id = enrollment.id))
    FROM public.enrollments enrollment JOIN public.payments payment ON payment.enrollment_id = enrollment.id
    WHERE payment.id = public.test_id(400 + i)
$$;

ALTER TABLE auth.users ADD COLUMN IF NOT EXISTS phone TEXT;
CREATE FUNCTION public.test_id(i INT) RETURNS UUID LANGUAGE sql IMMUTABLE AS $$ SELECT md5(i::TEXT)::UUID $$;
CREATE TABLE public.test_cases (i SERIAL PRIMARY KEY, kind TEXT, label TEXT, kept BOOLEAN);
INSERT INTO public.test_cases(kind, label, kept)
SELECT kind, label, kept FROM unnest(ARRAY['COURSE', 'ACTIVITY', 'CAMP', 'COMPETITION']) kind,
    (VALUES ('cash unpaid', false), ('card not started', false), ('free', false), ('cash paid', true),
        ('card paid', true), ('card pending', true), ('card failed', true), ('refunded', true),
        ('partly refunded', true), ('present', true)) scenario(label, kept);
INSERT INTO public.test_cases(kind, label, kept) VALUES (NULL, 'no enrollment', false);
DO $$ BEGIN
    IF EXISTS (SELECT 1 FROM pg_attribute WHERE attrelid = 'public.payments'::regclass AND attname = 'deposit_paid_at') THEN
        INSERT INTO public.test_cases(kind, label, kept) VALUES ('CAMP', 'deposit paid', true);
    END IF;
END $$;
GRANT SELECT ON public.test_cases TO authenticated;

SET session_replication_role = replica;
INSERT INTO auth.users(id, email) SELECT public.test_id(i), 'p' || i || '@local.test' FROM generate_series(1, 3) i;
INSERT INTO public.profiles(id, email, name, role, enabled)
SELECT public.test_id(i), 'p' || i || '@local.test', 'Nume ' || i, CASE i WHEN 3 THEN 'ADMIN' ELSE 'PARENT' END, true
FROM generate_series(1, 3) i;
INSERT INTO public.children(id, parent_id, name, birth_date)
SELECT public.test_id(100 + i), public.test_id(1), 'Copil ' || i, DATE '2016-05-17' FROM public.test_cases;
INSERT INTO public.enrollments(id, kind, entity_id, child_id, status)
SELECT public.test_id(200 + i), kind, public.test_id(10), public.test_id(100 + i),
    CASE WHEN label IN ('free', 'cash paid', 'card paid', 'present') THEN 'ACTIVE' ELSE 'PENDING' END
FROM public.test_cases WHERE kind IS NOT NULL;
INSERT INTO public.payments(id, enrollment_id, method, amount, currency, status, gateway_txn_id, amount_refunded)
SELECT public.test_id(300 + i), public.test_id(200 + i), CASE WHEN label LIKE 'card%' THEN 'CARD' ELSE 'CASH' END,
    CASE WHEN label IN ('free', 'present') THEN 0 ELSE 5000 END, 'RON',
    CASE WHEN label IN ('free', 'cash paid', 'card paid', 'present') THEN 'SUCCEEDED'
        WHEN label = 'card failed' THEN 'FAILED' WHEN label = 'refunded' THEN 'REFUNDED'
        WHEN label = 'partly refunded' THEN 'PARTIAL' ELSE 'PENDING' END,
    CASE WHEN label IN ('card paid', 'card pending', 'card failed') THEN 'cs_test_' || i END,
    CASE label WHEN 'refunded' THEN 5000 WHEN 'partly refunded' THEN 1000 ELSE 0 END
FROM public.test_cases WHERE kind IS NOT NULL;
DO $$ BEGIN
    IF EXISTS (SELECT 1 FROM public.test_cases WHERE label = 'deposit paid') THEN
        ALTER TABLE public.payments DROP CONSTRAINT payments_price_snapshot_check;
        EXECUTE 'UPDATE public.payments SET deposit_amount = 1000, deposit_paid_at = now(), pricing_snapshot = ''{}''
            WHERE id = (SELECT public.test_id(300 + i) FROM public.test_cases WHERE label = ''deposit paid'')';
    END IF;
END $$;
INSERT INTO public.payment_refunds(payment_id, method, amount, reason, status, origin)
SELECT public.test_id(300 + i), 'CASH', CASE label WHEN 'refunded' THEN 5000 ELSE 1000 END, 'Renunțare', 'succeeded', 'ADMIN'
FROM public.test_cases WHERE label IN ('refunded', 'partly refunded');
INSERT INTO public.attendance(occurrence_id, child_id, status)
SELECT public.test_id(11), public.test_id(100 + i), 'PRESENT' FROM public.test_cases WHERE kind = 'COURSE' AND label = 'present';
INSERT INTO public.activity_attendance(activity_id, child_id, status)
SELECT public.test_id(10), public.test_id(100 + i), 'PRESENT' FROM public.test_cases WHERE kind = 'ACTIVITY' AND label = 'present';
INSERT INTO public.camp_participation(enrollment_id, camp_id, arrived_at)
SELECT public.test_id(200 + i), public.test_id(10), now() FROM public.test_cases WHERE kind = 'CAMP' AND label = 'present';
INSERT INTO public.competition_registrations(id, enrollment_id, competition_id, category_id, route_id,
    category_name_snapshot, route_name_snapshot, gpx_storage_path_snapshot, age_at_registration, accepted_price_bani)
SELECT public.test_id(400 + i), public.test_id(200 + i), public.test_id(10), public.test_id(12), public.test_id(13),
    'Copii', 'Traseu', public.test_id(10) || '/routes/' || public.test_id(13) || '/' || public.test_id(14) || '.gpx', 10, 0
FROM public.test_cases WHERE kind = 'COMPETITION';
INSERT INTO public.competition_podium_results(competition_id, category_id, registration_id, place)
SELECT public.test_id(10), public.test_id(12), public.test_id(400 + i), 1
FROM public.test_cases WHERE kind = 'COMPETITION' AND label = 'present';
INSERT INTO public.children(id, parent_id, name, birth_date) VALUES
    (public.test_id(501), public.test_id(2), 'Copil', DATE '2016-05-17');
INSERT INTO public.enrollments(id, kind, entity_id, child_id, status) VALUES
    (public.test_id(502), 'COURSE', public.test_id(10), public.test_id(501), 'PENDING');
INSERT INTO public.payments(id, enrollment_id, method, amount, currency, status, gateway_txn_id) VALUES
    (public.test_id(503), public.test_id(502), 'CARD', 5000, 'RON', 'PENDING', 'cs_test_x');
SET session_replication_role = origin;

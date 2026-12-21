ALTER TABLE auth.users ADD COLUMN IF NOT EXISTS phone TEXT;
CREATE FUNCTION public.test_id(i INT) RETURNS UUID LANGUAGE sql IMMUTABLE AS $$ SELECT md5(i::TEXT)::UUID $$;
CREATE FUNCTION public.test_day(days INT) RETURNS DATE LANGUAGE sql STABLE AS $$ SELECT (now() AT TIME ZONE 'Europe/Bucharest')::DATE + days $$;
CREATE TABLE public.test_cases (i INT PRIMARY KEY, kind TEXT, offer INT, status TEXT, amount INT, method TEXT, payment TEXT, txn TEXT);
INSERT INTO public.test_cases VALUES
    (1, 'ACTIVITY', 32, 'CANCELLED', 5000, 'CASH', 'FAILED', NULL),
    (2, 'CAMP', 33, 'ACTIVE', 5000, 'CASH', 'PENDING', NULL),
    (3, 'CAMP', 34, 'ACTIVE', 5000, 'CASH', 'SUCCEEDED', NULL),
    (4, 'CAMP', 35, 'CANCELLED', 5000, 'CARD', 'SUCCEEDED', 'pi_4'),
    (5, 'CAMP', 33, 'CANCELLED', 5000, 'CARD', 'FAILED', 'pi_5'),
    (6, 'CAMP', 33, 'CANCELLED', 5000, 'CARD', 'SUCCEEDED', 'pi_6'),
    (7, 'CAMP', 34, 'ACTIVE', 0, 'CARD', 'SUCCEEDED', NULL),
    (8, 'COURSE', 31, 'CANCELLED', 5000, 'CASH', 'FAILED', NULL),
    (9, 'COURSE', 31, 'ACTIVE', 5000, 'CASH', 'PENDING', NULL),
    (10, 'COURSE', 39, 'CANCELLED', 5000, 'CASH', 'FAILED', NULL),
    (11, 'COMPETITION', 36, 'ACTIVE', 0, 'CARD', 'SUCCEEDED', NULL),
    (12, 'CAMP', 33, 'CANCELLED', 5000, 'CASH', 'FAILED', NULL);

SET session_replication_role = replica;
INSERT INTO auth.users(id, email) SELECT public.test_id(i), 'p' || i || '@local.test' FROM generate_series(1, 20) i;
INSERT INTO public.profiles(id, email, name, role, enabled)
SELECT public.test_id(i), 'p' || i || '@local.test', 'Nume ' || i, CASE i WHEN 20 THEN 'COACH' ELSE 'PARENT' END, true
FROM generate_series(1, 20) i;
INSERT INTO public.children(id, parent_id, name, birth_date)
SELECT public.test_id(200 + i), public.test_id(i), 'Copil', DATE '2016-05-17' FROM generate_series(1, 20) i;
INSERT INTO public.courses(id, name, sport_id, coach_id, location_id, active)
VALUES (public.test_id(31), 'Curs de înot', public.test_id(21), public.test_id(20), public.test_id(22), true);
INSERT INTO public.activities(id, name, sport_id, coach_id, location_id, activity_date, start_time, end_time)
VALUES (public.test_id(32), 'Tură', public.test_id(21), public.test_id(20), public.test_id(22), public.test_day(-10), '10:00', '12:00');
INSERT INTO public.camps(id, title, slug, period_start, period_end) VALUES
    (public.test_id(33), 'Tabără viitoare', 'viitoare', public.test_day(5), public.test_day(10)),
    (public.test_id(34), 'Tabără trecută', 'trecuta', public.test_day(-400), public.test_day(-395)),
    (public.test_id(35), 'Tabără veche', 'veche', public.test_day(-1500), public.test_day(-1495));
INSERT INTO public.competitions(id, title, slug, description, start_at, end_at, registration_deadline_at, location_text)
VALUES (public.test_id(36), 'Concurs', 'concurs', 'Descriere', now() - INTERVAL '3 days', now() - INTERVAL '2 days', now() - INTERVAL '4 days', 'Timișoara');
INSERT INTO public.enrollments(id, kind, entity_id, child_id, status)
SELECT public.test_id(300 + i), kind, public.test_id(offer), public.test_id(200 + i), status FROM public.test_cases;
INSERT INTO public.payments(id, enrollment_id, method, amount, currency, status, gateway_txn_id, paid_at, created_at, updated_at)
SELECT public.test_id(400 + i), public.test_id(300 + i), method, amount, 'RON', payment, txn,
    CASE WHEN payment = 'SUCCEEDED' THEN public.test_day(CASE i WHEN 4 THEN -1500 ELSE -401 END)::TIMESTAMP AT TIME ZONE 'Europe/Bucharest' END,
    now() - INTERVAL '5 years', now() - INTERVAL '5 years' FROM public.test_cases;
INSERT INTO public.checkout_acceptances(id, user_id, kind, entity_id, enrollment_ids, payment_method, terms_version, terms_sha256, accepted_at)
SELECT public.test_id(500 + i), public.test_id(i), CASE kind WHEN 'COMPETITION' THEN 'CAMP' ELSE kind END, public.test_id(offer), ARRAY[public.test_id(300 + i)], method, '1.4', repeat('a', 64),
    '2026-12-11 22:30+00' FROM public.test_cases;
INSERT INTO public.course_occurrences(id, course_id, starts_at, ends_at)
VALUES (public.test_id(37), public.test_id(31), now() - INTERVAL '31 days', now() - INTERVAL '30 days');
SET session_replication_role = origin;

\set ON_ERROR_STOP on
SET client_min_messages = warning;

ALTER TABLE auth.users ADD COLUMN IF NOT EXISTS phone TEXT;
ALTER TABLE auth.users ADD COLUMN IF NOT EXISTS encrypted_password TEXT;
ALTER TABLE auth.users ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ;
CREATE TABLE IF NOT EXISTS auth.refresh_tokens (id BIGSERIAL PRIMARY KEY, user_id VARCHAR);

CREATE FUNCTION public.test_uuid(v INTEGER) RETURNS UUID LANGUAGE sql IMMUTABLE AS $$
    SELECT ('00000000-0000-0000-0000-' || lpad(v::TEXT, 12, '0'))::UUID
$$;
GRANT EXECUTE ON FUNCTION public.test_uuid(INTEGER) TO anon, authenticated, service_role;

-- Data saved before 00188 (variant A moves it to child_health_pending).
-- 1 PARENT A: child 101 (allergies + blank diet), 102 (no health data), 103 (medical notes only)
-- 2 PARENT B: child 201 (diet only)
-- 3 COACH   4 ADMIN
-- 5 PARENT C (hard deletion): child 501
-- 6 PARENT D (soft deletion, keeps a checkout acceptance): child 601, one feedback round with an answer
-- 7 COACH who owns child 701 (allergies)   8 PARENT, disabled: child 801
SET session_replication_role = replica;
INSERT INTO auth.users (id, email)
    SELECT public.test_uuid(v), 'user-' || v || '@local.test' FROM generate_series(1, 8) v;
INSERT INTO public.profiles (id, email, name, role, enabled, deleted_at) VALUES
    (public.test_uuid(1), 'user-1@local.test', 'Parinte A', 'PARENT', true, NULL),
    (public.test_uuid(2), 'user-2@local.test', 'Parinte B', 'PARENT', true, NULL),
    (public.test_uuid(3), 'user-3@local.test', 'Antrenor', 'COACH', true, NULL),
    (public.test_uuid(4), 'user-4@local.test', 'Admin', 'ADMIN', true, NULL),
    (public.test_uuid(5), 'user-5@local.test', 'Parinte C', 'PARENT', true, NULL),
    (public.test_uuid(6), 'user-6@local.test', 'Parinte D', 'PARENT', true, NULL),
    (public.test_uuid(7), 'user-7@local.test', 'Antrenor parinte', 'COACH', true, NULL),
    (public.test_uuid(8), 'user-8@local.test', 'Parinte dezactivat', 'PARENT', false, NULL);
INSERT INTO public.children (id, parent_id, name, birth_date, qr_token, allergies, medical_notes, dietary_restrictions, swim_level) VALUES
    (public.test_uuid(101), public.test_uuid(1), 'Copil 101', '2016-03-01', 'qr101', 'arahide', NULL, '  ', 'yes'),
    (public.test_uuid(102), public.test_uuid(1), 'Copil 102', '2017-03-01', 'qr102', NULL, NULL, NULL, NULL),
    (public.test_uuid(103), public.test_uuid(1), 'Copil 103', '2018-03-01', 'qr103', NULL, 'astm, ventolin', NULL, NULL),
    (public.test_uuid(201), public.test_uuid(2), 'Copil 201', '2015-03-01', 'qr201', NULL, NULL, 'vegetarian', NULL),
    (public.test_uuid(501), public.test_uuid(5), 'Copil 501', '2016-05-01', 'qr501', NULL, NULL, NULL, NULL),
    (public.test_uuid(601), public.test_uuid(6), 'Copil 601', '2016-06-01', 'qr601', NULL, NULL, NULL, NULL),
    (public.test_uuid(701), public.test_uuid(7), 'Copil 701', '2016-07-01', 'qr701', 'lactoza', NULL, NULL, NULL),
    (public.test_uuid(801), public.test_uuid(8), 'Copil 801', '2016-08-01', 'qr801', NULL, NULL, NULL, NULL);
INSERT INTO public.checkout_acceptances (user_id, kind, entity_id, enrollment_ids, payment_method, terms_version, terms_sha256)
    VALUES (public.test_uuid(6), 'CAMP', public.test_uuid(9001), ARRAY[public.test_uuid(9101)], 'CASH', '1.3', repeat('a', 64));
INSERT INTO public.feedback_rounds (id, offer_kind, camp_id, parent_id, round_number, opens_at, closes_at)
    VALUES (public.test_uuid(9201), 'CAMP', public.test_uuid(9001), public.test_uuid(6), 1, now() - INTERVAL '1 day', now() + INTERVAL '6 days');
INSERT INTO public.feedback_answers (round_id, parent_id, score) VALUES (public.test_uuid(9201), public.test_uuid(6), 5);
SET session_replication_role = origin;

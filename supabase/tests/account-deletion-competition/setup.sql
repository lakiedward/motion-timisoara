BEGIN;
ALTER TABLE auth.users ADD COLUMN IF NOT EXISTS phone TEXT;
CREATE FUNCTION public.test_id(i INT) RETURNS UUID LANGUAGE sql IMMUTABLE AS $$ SELECT md5(i::TEXT)::UUID $$;
CREATE TABLE public.test_cases (
    i INT PRIMARY KEY,
    label TEXT NOT NULL,
    adult BOOLEAN NOT NULL,
    price BIGINT NOT NULL,
    method TEXT NOT NULL,
    paid BOOLEAN NOT NULL,
    place INT,
    mode TEXT NOT NULL,
    enrollment_id UUID
);
INSERT INTO public.test_cases VALUES
    (1, 'child paid cash with result', false, 5000, 'CASH', true, 1, 'anonymized'),
    (2, 'child paid card', false, 5000, 'CARD', true, NULL, 'anonymized'),
    (3, 'child unpaid', false, 5000, 'CASH', false, NULL, 'deleted'),
    (4, 'child free with result', false, 0, 'CARD', true, 2, 'anonymized'),
    (5, 'adult paid cash with result', true, 5000, 'CASH', true, 1, 'anonymized'),
    (6, 'adult paid card', true, 5000, 'CARD', true, NULL, 'anonymized'),
    (7, 'adult unpaid', true, 5000, 'CASH', false, NULL, 'deleted'),
    (8, 'adult free with result', true, 0, 'CARD', true, 2, 'anonymized'),
    (9, 'adult unpaid with paid child', true, 5000, 'CASH', false, NULL, 'anonymized'),
    (10, 'adult paid, account kept', true, 5000, 'CASH', true, 3, 'kept');

SET LOCAL session_replication_role = replica;
INSERT INTO auth.users(id, email)
SELECT public.test_id(i), 'person' || i || '@local.test' FROM generate_series(1, 12) i;
INSERT INTO public.profiles(id, email, name, phone, role, enabled)
SELECT public.test_id(i), 'person' || i || '@local.test', 'Nume Test' || i, '07000000' || i,
    CASE i WHEN 11 THEN 'CLUB' WHEN 12 THEN 'ADMIN' ELSE 'PARENT' END, true
FROM generate_series(1, 12) i;
INSERT INTO public.clubs(id, name, owner_user_id, approved_at)
VALUES (public.test_id(20), 'Club', public.test_id(11), now());
INSERT INTO public.children(id, parent_id, name, birth_date)
SELECT public.test_id(100 + i), public.test_id(i), 'Copil Test' || i, DATE '2016-05-17'
FROM public.test_cases WHERE NOT adult OR i = 9;
INSERT INTO public.competitions(id, title, slug, description, club_id, start_at, end_at,
    registration_deadline_at, location_text, allow_cash)
VALUES (public.test_id(30), 'Concurs', 'concurs', 'Descriere', public.test_id(20),
    now() + INTERVAL '2 days', now() + INTERVAL '3 days', now() + INTERVAL '1 day', 'Timișoara', true);
INSERT INTO public.competition_routes(id, competition_id, name, description)
VALUES (public.test_id(31), public.test_id(30), 'Traseu', 'Descriere');
INSERT INTO public.competition_age_categories(id, competition_id, route_id, name, age_from, age_to, price_bani)
SELECT public.test_id(id), public.test_id(30), public.test_id(31), name, age_from, age_to, price
FROM (VALUES
    (40, 'Copii', 5, 17, 5000), (41, 'Copii gratuit', 5, 17, 0),
    (42, 'Adulți', 18, 99, 5000), (43, 'Adulți gratuit', 18, 99, 0)
) category(id, name, age_from, age_to, price);
SET LOCAL session_replication_role = origin;

CREATE FUNCTION public.test_quote(p_adult BOOLEAN, p_participant UUID, p_price BIGINT, p_birth DATE)
RETURNS JSONB LANGUAGE plpgsql AS $$
DECLARE
    category UUID := public.test_id(40 + CASE WHEN p_adult THEN 2 ELSE 0 END + CASE WHEN p_price = 0 THEN 1 ELSE 0 END);
    competition UUID := public.test_id(30);
    route UUID := public.test_id(31);
    version TEXT;
    person JSONB;
BEGIN
    version := CASE WHEN p_adult
        THEN public.competition_price_version(competition, p_participant, p_birth, category, route, NULL, p_price)
        ELSE public.competition_price_version(competition, p_participant, category, route, NULL, p_price) END;
    person := CASE WHEN p_adult
        THEN jsonb_build_object('adultProfileId', p_participant, 'adultBirthDate', p_birth)
        ELSE jsonb_build_object('childId', p_participant) END;
    RETURN person || jsonb_build_object(
        'categoryId', category, 'amount', p_price, 'currency', 'RON', 'priceVersion', version,
        'snapshot', jsonb_build_object('childId', NULL) || person || jsonb_build_object(
            'schemaVersion', 2, 'kind', 'COMPETITION', 'entityId', competition, 'categoryId', category,
            'routeId', route, 'gpxStoragePath', NULL, 'sourceUnitAmount', p_price, 'sourceCurrency', 'RON',
            'quantity', 1, 'eurRonRateMicros', NULL, 'amount', p_price, 'currency', 'RON', 'priceVersion', version));
END $$;

CREATE FUNCTION public.test_enroll(p_parent UUID, p_quote JSONB, p_method TEXT, p_paid BOOLEAN)
RETURNS UUID LANGUAGE plpgsql AS $$
DECLARE enrollment UUID; payment public.payments;
BEGIN
    enrollment := (public.save_competition_registration(
        p_parent, public.test_id(30), p_method, jsonb_build_array(p_quote),
        '{"name":"Plătitor","email":"plata@local.test"}') ->> 'enrollmentId')::UUID;
    SELECT * INTO payment FROM public.payments WHERE enrollment_id = enrollment;
    IF p_paid AND payment.status = 'PENDING' THEN
        IF payment.method = 'CARD' THEN
            UPDATE public.payments SET gateway_txn_id = 'pi_' || id WHERE id = payment.id;
        END IF;
        PERFORM public.apply_enrollment_payment_result(payment.id, 'SUCCEEDED', payment.amount,
            payment.currency, payment.method, CASE payment.method WHEN 'CARD' THEN 'pi_' || payment.id END);
    END IF;
    RETURN enrollment;
END $$;

GRANT EXECUTE ON FUNCTION public.test_id(INT) TO authenticated, service_role;
GRANT ALL ON public.test_cases TO service_role;
GRANT SELECT ON public.test_cases TO authenticated;
SET LOCAL ROLE service_role;
UPDATE public.test_cases SET enrollment_id = public.test_enroll(public.test_id(i),
    public.test_quote(adult, public.test_id(CASE WHEN adult THEN i ELSE 100 + i END), price, DATE '1983-04-19'),
    method, paid);
DO $$ BEGIN PERFORM public.test_enroll(public.test_id(9),
    public.test_quote(false, public.test_id(109), 5000, NULL), 'CASH', true);
END $$;
RESET ROLE;

SET LOCAL session_replication_role = replica;
UPDATE public.competitions SET start_at = now() - INTERVAL '2 days', end_at = now() - INTERVAL '1 day',
    registration_deadline_at = now() - INTERVAL '3 days';
SET LOCAL session_replication_role = origin;

SET LOCAL "request.jwt.claim.sub" = '6512bd43-d9ca-a6e0-2c99-0b0a82652dca';
SET LOCAL ROLE authenticated;
INSERT INTO public.competition_podium_results(competition_id, category_id, registration_id, place)
SELECT registration.competition_id, registration.category_id, registration.id, test.place
FROM public.test_cases test
JOIN public.competition_registrations registration USING (enrollment_id)
WHERE test.place IS NOT NULL;
INSERT INTO public.competition_podium_publications(competition_id, category_id)
SELECT DISTINCT competition_id, category_id FROM public.competition_podium_results;
RESET ROLE;
DO $$ BEGIN
    ASSERT (SELECT count(*) = 5 FROM public.get_published_competition_podium(public.test_id(30)));
END $$;
CREATE SEQUENCE public.test_person START 200;
COMMIT;

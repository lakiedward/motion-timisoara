ALTER TABLE auth.users ADD COLUMN IF NOT EXISTS phone TEXT;
CREATE FUNCTION public.test_id(i INT) RETURNS UUID LANGUAGE sql IMMUTABLE AS $$ SELECT md5(i::TEXT)::UUID $$;
SET session_replication_role = replica;
INSERT INTO auth.users(id, email) SELECT public.test_id(i), 'p' || i || '@local.test' FROM generate_series(1, 5) i;
INSERT INTO public.profiles(id, email, name, role, enabled)
SELECT public.test_id(i), 'p' || i || '@local.test', 'Cont ' || i, CASE i WHEN 3 THEN 'ADMIN' ELSE 'PARENT' END, true
FROM generate_series(1, 5) i;
INSERT INTO public.children(id, parent_id, name, birth_date)
SELECT public.test_id(200 + i), public.test_id(1), 'Copil ' || i, DATE '2016-05-17' FROM generate_series(1, 2) i;
INSERT INTO public.clubs(id, name, owner_user_id, approved_at) VALUES (public.test_id(1004), 'Club', public.test_id(3), now());
INSERT INTO public.competitions(id, title, slug, description, club_id, start_at, end_at, registration_deadline_at, location_text, allow_cash)
VALUES (public.test_id(1000), 'Concurs', 'concurs', 'Descriere', public.test_id(1004),
    now() + INTERVAL '2 days', now() + INTERVAL '3 days', now() + INTERVAL '1 day', 'Timișoara', true);
INSERT INTO public.competition_routes(id, competition_id, name, description)
VALUES (public.test_id(1003), public.test_id(1000), 'Traseu', 'Descriere');
INSERT INTO public.competition_age_categories(id, competition_id, route_id, name, age_from, age_to, price_bani)
VALUES (public.test_id(1002), public.test_id(1000), public.test_id(1003), 'Deschis', 5, 99, 5000),
    (public.test_id(1005), public.test_id(1000), public.test_id(1003), 'Gratuit', 5, 99, 0);
INSERT INTO public.enrollments(id, kind, entity_id, adult_profile_id, status)
VALUES (public.test_id(900), 'COMPETITION', public.test_id(1000), public.test_id(3), 'ACTIVE');
SET session_replication_role = origin;

CREATE FUNCTION public.test_register(v_children INT[], adult INT, method TEXT, acceptance JSONB, category INT DEFAULT 1002, price INT DEFAULT 5000) RETURNS JSONB
LANGUAGE plpgsql SET search_path = '' AS $$
DECLARE
    v_quotes JSONB := '[]';
    v_version TEXT;
    v_child INT;
    v_base JSONB := jsonb_build_object('categoryId', public.test_id(category), 'amount', price, 'currency', 'RON');
    v_snapshot JSONB := v_base || jsonb_build_object('schemaVersion', 2, 'kind', 'COMPETITION', 'entityId', public.test_id(1000),
        'routeId', public.test_id(1003), 'gpxStoragePath', NULL, 'sourceUnitAmount', price, 'sourceCurrency', 'RON',
        'quantity', 1, 'eurRonRateMicros', NULL);
BEGIN
    FOREACH v_child IN ARRAY v_children LOOP
        v_version := public.competition_price_version(public.test_id(1000), public.test_id(v_child), public.test_id(category), public.test_id(1003), NULL, price);
        v_quotes := v_quotes || jsonb_build_array(v_base || jsonb_build_object('childId', public.test_id(v_child), 'priceVersion', v_version,
            'snapshot', v_snapshot || jsonb_build_object('childId', public.test_id(v_child), 'priceVersion', v_version)));
    END LOOP;
    IF adult IS NOT NULL THEN
        v_version := public.competition_price_version(public.test_id(1000), public.test_id(adult), DATE '1983-04-19', public.test_id(category), public.test_id(1003), NULL, price);
        v_quotes := v_quotes || jsonb_build_array(v_base || jsonb_build_object('adultProfileId', public.test_id(adult), 'adultBirthDate', '1983-04-19', 'priceVersion', v_version,
            'snapshot', v_snapshot || jsonb_build_object('childId', NULL, 'adultProfileId', public.test_id(adult), 'adultBirthDate', '1983-04-19', 'priceVersion', v_version)));
    END IF;
    RETURN public.save_competition_registration_with_acceptance(public.test_id(coalesce(adult, 1)), public.test_id(1000), method, v_quotes, NULL, acceptance);
END $$;

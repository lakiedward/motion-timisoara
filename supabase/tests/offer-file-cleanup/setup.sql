ALTER TABLE auth.users ADD COLUMN IF NOT EXISTS phone TEXT;
ALTER TABLE public.course_photos ALTER COLUMN content_type DROP NOT NULL;
CREATE FUNCTION public.test_id(i INT) RETURNS UUID LANGUAGE sql IMMUTABLE AS $$ SELECT md5(i::TEXT)::UUID $$;
CREATE TABLE public.test_kinds (i INT PRIMARY KEY, kind TEXT, offers TEXT, photos TEXT, documents TEXT);
INSERT INTO public.test_kinds VALUES (1, 'COURSE', 'courses', 'course-photos', 'course-rules'),
    (2, 'ACTIVITY', 'activities', 'activity-photos', 'activity-rules'), (3, 'CAMP', 'camps', 'camp-photos', 'camp-rules'),
    (4, 'COMPETITION', 'competitions', 'competition-photos', 'competition-routes');
GRANT SELECT ON public.test_kinds TO authenticated;

SET session_replication_role = replica;
INSERT INTO auth.users(id, email) SELECT public.test_id(i), 'p' || i || '@local.test' FROM generate_series(1, 6) i;
INSERT INTO public.profiles(id, email, name, role, enabled)
SELECT public.test_id(i), 'p' || i || '@local.test', 'Nume ' || i, CASE WHEN i < 3 THEN 'COACH' ELSE 'PARENT' END, true
FROM generate_series(1, 6) i;
INSERT INTO public.sports(id, code, name) VALUES (public.test_id(9), 'test-sport', 'Test') ON CONFLICT DO NOTHING;
INSERT INTO public.children(id, parent_id, name, birth_date, photo_storage_path)
SELECT public.test_id(200 + i), public.test_id(i), 'Copil', DATE '2016-05-17', public.test_id(i) || '/photo.jpg'
FROM generate_series(3, 6) i;
INSERT INTO public.locations(id, name, type) VALUES (public.test_id(7), 'Parc', 'OTHER');
SET session_replication_role = origin;
INSERT INTO storage.objects(bucket_id, name)
SELECT 'child-photos', public.test_id(i) || '/photo.jpg' FROM generate_series(3, 6) i;

CREATE FUNCTION public.test_offers(base INT) RETURNS VOID LANGUAGE plpgsql AS $$
DECLARE
    entry public.test_kinds;
    offer UUID;
BEGIN
    SET LOCAL session_replication_role = replica;
    INSERT INTO public.courses(id, name, coach_id, location_id, sport_id)
        SELECT public.test_id(base + 1), 'Curs', public.test_id(1), public.test_id(7), id FROM public.sports LIMIT 1;
    INSERT INTO public.activities(id, name, coach_id, location_id, sport_id, activity_date, start_time, end_time)
        SELECT public.test_id(base + 2), 'Activitate', public.test_id(1), public.test_id(7), id, DATE '2030-01-01', '10:00', '11:00'
        FROM public.sports LIMIT 1;
    INSERT INTO public.camps(id, title, slug, coach_id, period_start, period_end)
        VALUES (public.test_id(base + 3), 'Tabără', 'tabara-' || base, public.test_id(1), DATE '2030-01-01', DATE '2030-01-05');
    INSERT INTO public.competitions(id, title, slug, description, coach_id, location_text, start_at, end_at, registration_deadline_at)
        VALUES (public.test_id(base + 4), 'Concurs', 'concurs-' || base, 'Concurs', public.test_id(1), 'Parc',
            TIMESTAMPTZ '2030-01-02', TIMESTAMPTZ '2030-01-03', TIMESTAMPTZ '2030-01-01');
    FOR entry IN SELECT * FROM public.test_kinds LOOP
        offer := public.test_id(base + entry.i);
        INSERT INTO storage.objects(bucket_id, name) VALUES
            (entry.photos, offer || '/hero/' || public.test_id(1) || '.jpg'),
            (entry.photos, offer || '/gallery/' || public.test_id(2) || '.jpg'),
            (entry.photos, offer || '/routes/' || public.test_id(8) || '/gallery/' || public.test_id(3) || '.jpg'),
            (entry.documents, offer || '/' || public.test_id(4) || '.pdf');
        EXECUTE format('UPDATE public.%I SET hero_photo_storage_path = $1 WHERE id = $2', entry.offers)
            USING offer || '/hero/' || public.test_id(1) || '.jpg', offer;
    END LOOP;
    INSERT INTO public.course_photos(course_id, storage_path) VALUES
        (public.test_id(base + 1), public.test_id(base + 1) || '/gallery/' || public.test_id(2) || '.jpg');
    INSERT INTO public.activity_photos(activity_id, storage_path) VALUES
        (public.test_id(base + 2), public.test_id(base + 2) || '/gallery/' || public.test_id(2) || '.jpg');
    INSERT INTO public.camp_photos(camp_id, storage_path) VALUES
        (public.test_id(base + 3), public.test_id(base + 3) || '/gallery/' || public.test_id(2) || '.jpg');
    SET LOCAL session_replication_role = origin;
END $$;
CREATE FUNCTION public.test_delete(actor INT, entry public.test_kinds, offer INT) RETURNS INT LANGUAGE plpgsql AS $$
DECLARE changed INT;
BEGIN
    PERFORM set_config('request.jwt.claim.sub', public.test_id(actor)::TEXT, true);
    SET LOCAL ROLE authenticated;
    EXECUTE format('DELETE FROM public.%I WHERE id = $1', entry.offers) USING public.test_id(offer + entry.i);
    GET DIAGNOSTICS changed = ROW_COUNT;
    RESET ROLE;
    RETURN changed;
END $$;
CREATE FUNCTION public.test_files() RETURNS TABLE (bucket_id TEXT, name TEXT) LANGUAGE plpgsql AS $$ BEGIN
    RETURN QUERY SELECT DISTINCT cleanup.bucket_id, file.name FROM private.file_cleanup cleanup
        CROSS JOIN LATERAL private.unused_files(cleanup.bucket_id, cleanup.prefix) file;
END $$;
DO $$ BEGIN PERFORM public.test_offers(1000); END $$;
DO $$ BEGIN PERFORM public.test_offers(1100); END $$;

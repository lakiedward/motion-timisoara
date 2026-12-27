DO $$ BEGIN PERFORM public.test_offers(1200); END $$;
DO $$
DECLARE entry public.test_kinds;
BEGIN
    FOR entry IN SELECT * FROM public.test_kinds LOOP
        ASSERT public.test_delete(1, entry, 1200) = 1;
    END LOOP;
END $$;
UPDATE public.camps SET hero_photo_storage_path = id || '/moti/cover.jpg' WHERE id = public.test_id(1103);
INSERT INTO storage.objects(bucket_id, name) VALUES ('child-photos', public.test_id(99) || '/photo.jpg'),
    ('course-photos', 'loose.jpg'), ('course-photos', 'not-an-id/hero/photo.jpg'),
    ('coach-photos', public.test_id(98) || '/photo.jpg'), ('sport-photos', public.test_id(97) || '/photo.jpg');
UPDATE storage.objects SET created_at = now() - INTERVAL '2 days' WHERE bucket_id = 'child-photos';
INSERT INTO storage.objects(bucket_id, name, created_at) VALUES
    ('child-photos', public.test_id(4) || '/replaced.jpg', now() - INTERVAL '2 days'),
    ('child-photos', public.test_id(4) || '/uploading.jpg', now());

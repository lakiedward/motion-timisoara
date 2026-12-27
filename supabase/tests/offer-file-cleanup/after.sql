DO $$ BEGIN
    ASSERT (SELECT array_agg(name) = ARRAY[public.test_id(4) || '/replaced.jpg'] FROM public.test_files()
        WHERE starts_with(name, public.test_id(4)::TEXT)), 'Only the old unused photo of an active parent is listed';
    DELETE FROM storage.objects WHERE name IN (public.test_id(4) || '/replaced.jpg', public.test_id(4) || '/uploading.jpg');
    DELETE FROM private.file_cleanup WHERE prefix = public.test_id(4) || '/replaced.jpg';
    ASSERT (SELECT count(*) = 17 AND count(*) FILTER (WHERE bucket_id = 'child-photos') = 1
        AND bool_and(split_part(name, '/', 1) IN (SELECT public.test_id(n)::TEXT FROM unnest(ARRAY[99, 1201, 1202, 1203, 1204]) n))
        FROM public.test_files()), 'Earlier leftovers are not all found';
END $$;
DELETE FROM storage.objects file USING public.test_files() gone
    WHERE file.bucket_id = gone.bucket_id AND file.name = gone.name;

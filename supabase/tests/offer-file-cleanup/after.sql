DO $$ BEGIN
    ASSERT (SELECT count(*) = 17 AND count(*) FILTER (WHERE bucket_id = 'child-photos') = 1
        AND bool_and(split_part(name, '/', 1) IN (SELECT public.test_id(n)::TEXT FROM unnest(ARRAY[99, 1201, 1202, 1203, 1204]) n))
        FROM public.next_files_to_clean(1000)), 'Earlier leftovers are not all found';
END $$;
DELETE FROM storage.objects file USING public.next_files_to_clean(1000) gone
    WHERE file.bucket_id = gone.bucket_id AND file.name = gone.name;

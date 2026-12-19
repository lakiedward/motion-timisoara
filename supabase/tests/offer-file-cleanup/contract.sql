BEGIN;
ALTER VIEW vault.decrypted_secrets RENAME TO original_secrets;
ALTER TABLE public.camp_templates DROP CONSTRAINT camp_templates_age_prices_ck;
CREATE VIEW vault.decrypted_secrets AS SELECT 'service_role_key'::TEXT AS name, 'local-test-only'::TEXT AS decrypted_secret;
DO $$
DECLARE
    entry public.test_kinds;
    stored BIGINT;
    calls BIGINT;
    refusal TEXT;
BEGIN
    ASSERT NOT EXISTS (SELECT 1 FROM public.next_files_to_clean(1000));
    ASSERT NOT has_function_privilege('authenticated', 'public.next_files_to_clean(integer)', 'EXECUTE')
        AND NOT has_function_privilege('anon', 'public.next_files_to_clean(integer)', 'EXECUTE')
        AND has_function_privilege('service_role', 'public.next_files_to_clean(integer)', 'EXECUTE');
    INSERT INTO public.camp_templates(id, name, coach_id, currency, age_prices, description)
        SELECT public.test_id(700), 'Șablon', public.test_id(1), 'RON', '[]',
            'https://local.test/camp-photos/' || public.test_id(1003) || '/gallery/' || public.test_id(2) || '.jpg';

    FOR entry IN SELECT * FROM public.test_kinds ORDER BY i LOOP
        ASSERT public.test_delete(2, entry, 1000) = 0, 'Another coach deleted ' || entry.offers;
        INSERT INTO public.enrollments(id, kind, entity_id, child_id, status)
            VALUES (public.test_id(800), entry.kind, public.test_id(1000 + entry.i), public.test_id(203), 'CANCELLED');
        BEGIN
            PERFORM public.test_delete(1, entry, 1000);
            refusal := 'none';
        EXCEPTION WHEN foreign_key_violation THEN
            refusal := SQLERRM;
        END;
        RESET ROLE;
        ASSERT refusal = 'OFFER_HAS_HISTORY', refusal;
        DELETE FROM public.enrollments WHERE id = public.test_id(800);
        SET CONSTRAINTS ALL IMMEDIATE;
        ASSERT NOT EXISTS (SELECT 1 FROM public.next_files_to_clean(1000));

        SET CONSTRAINTS ALL DEFERRED;
        SELECT count(*) INTO stored FROM storage.objects;
        SELECT count(*) INTO calls FROM net.http_request_queue;
        ASSERT public.test_delete(1, entry, 1000) = 1;
        SET CONSTRAINTS ALL IMMEDIATE;
        ASSERT (SELECT count(*) FROM net.http_request_queue) = calls + CASE WHEN entry.i = 1 THEN 1 ELSE 0 END, 'One call per transaction';
        ASSERT (SELECT count(*) = CASE entry.kind WHEN 'CAMP' THEN 3 ELSE 4 END
                AND bool_and(split_part(name, '/', 1) = public.test_id(1000 + entry.i)::TEXT
                    AND bucket_id IN (entry.photos, entry.documents))
            FROM public.next_files_to_clean(1000)), entry.offers;
        ASSERT (SELECT count(*) = 1 FROM public.next_files_to_clean(1));
        DELETE FROM storage.objects file USING public.next_files_to_clean(2) gone
            WHERE file.bucket_id = gone.bucket_id AND file.name = gone.name;
        ASSERT (SELECT count(*) = CASE entry.kind WHEN 'CAMP' THEN 1 ELSE 2 END FROM public.next_files_to_clean(1000)), 'The rest must stay queued';
        DELETE FROM storage.objects file USING public.next_files_to_clean(1000) gone
            WHERE file.bucket_id = gone.bucket_id AND file.name = gone.name;
        ASSERT (SELECT count(*) FROM storage.objects) = stored - CASE entry.kind WHEN 'CAMP' THEN 3 ELSE 4 END;
    END LOOP;

    DELETE FROM public.camp_templates WHERE id = public.test_id(700);
    ASSERT (SELECT count(*) = 1 FROM public.next_files_to_clean(1000)), 'The file is released with its last use';
    DELETE FROM storage.objects file USING public.next_files_to_clean(1000) gone
        WHERE file.bucket_id = gone.bucket_id AND file.name = gone.name;
    INSERT INTO storage.objects(bucket_id, name) VALUES ('course-photos', public.test_id(1001) || '/hero/late.jpg');
    ASSERT (SELECT count(*) = 1 FROM public.next_files_to_clean(1000)), 'A late upload is found';
    UPDATE private.file_cleanup SET requested_at = now() - INTERVAL '8 days';
    PERFORM private.run_file_cleanup();
    ASSERT (SELECT array_agg(prefix) = ARRAY[public.test_id(1001) || '/'] FROM private.file_cleanup);
END $$;
ROLLBACK;

BEGIN;
SET LOCAL session_replication_role = replica;
DO $$
DECLARE
    entry RECORD;
    refused BOOLEAN;
BEGIN
    FOR entry IN SELECT offers, i FROM public.test_kinds LOOP
        BEGIN
            EXECUTE format('UPDATE public.%I SET hero_photo_storage_path = $1 WHERE id = $2', entry.offers)
                USING public.test_id(1100 + entry.i) || '/hero/' || public.test_id(1) || '.jpg', public.test_id(1000 + entry.i);
            refused := false;
        EXCEPTION WHEN check_violation THEN refused := true;
        END;
        ASSERT refused, entry.offers;
        EXECUTE format('UPDATE public.%I SET hero_photo_storage_path = NULL WHERE id = $1', entry.offers)
            USING public.test_id(1000 + entry.i);
    END LOOP;
    FOR entry IN SELECT * FROM (VALUES ('course_photos', 'course_id', 1001), ('activity_photos', 'activity_id', 1002),
        ('camp_photos', 'camp_id', 1003)) photos(gallery, parent, i) LOOP
        BEGIN
            EXECUTE format('INSERT INTO public.%I(%I, storage_path) VALUES ($1, $2)', entry.gallery, entry.parent)
                USING public.test_id(entry.i), public.test_id(entry.i + 100) || '/gallery/' || public.test_id(2) || '.jpg';
            refused := false;
        EXCEPTION WHEN check_violation THEN refused := true;
        END;
        ASSERT refused, entry.gallery;
    END LOOP;
END $$;
ROLLBACK;

BEGIN;
SET CONSTRAINTS ALL IMMEDIATE;
DO $$
BEGIN
    UPDATE public.children SET photo_storage_path = public.test_id(4) || '/p' WHERE id = public.test_id(203);
    ASSERT (SELECT array_agg(name) = ARRAY[public.test_id(3) || '/photo.jpg'] FROM public.next_files_to_clean());
    UPDATE public.children SET photo_storage_path = NULL WHERE id IN (public.test_id(203), public.test_id(204));
    ASSERT (SELECT count(*) = 2 FROM public.next_files_to_clean());
    UPDATE public.children SET photo_storage_path = public.test_id(4) || '/photo.jpg' WHERE id = public.test_id(204);
    ASSERT (SELECT count(*) = 1 FROM public.next_files_to_clean()), 'A photo in use again stays';
    UPDATE public.children SET photo_storage_path = public.test_id(4) || '/' WHERE id = public.test_id(203);
    UPDATE public.children SET photo_storage_path = NULL WHERE id = public.test_id(203);
    ASSERT NOT EXISTS (SELECT 1 FROM private.file_cleanup WHERE starts_with(prefix, public.test_id(4) || '/')
        AND prefix <> public.test_id(4) || '/photo.jpg'), 'Another family folder was queued';

    INSERT INTO storage.objects(bucket_id, name) VALUES ('child-photos', public.test_id(5) || '/old.jpg');
    PERFORM set_config('request.jwt.claim.sub', public.test_id(5)::TEXT, true);
    SET LOCAL ROLE authenticated;
    ASSERT public.delete_my_account() ->> 'mode' = 'deleted';
    RESET ROLE;
    ASSERT (SELECT count(*) = 2 FROM public.next_files_to_clean() WHERE starts_with(name, public.test_id(5) || '/'));
    INSERT INTO public.checkout_acceptances(user_id, kind, entity_id, enrollment_ids, payment_method, terms_version, terms_sha256,
            rules_source, rules_sha256, rules_file_path)
        VALUES (public.test_id(6), 'CAMP', public.test_id(1003), ARRAY[public.test_id(900)], 'CASH', '1.4', repeat('a', 64),
            'FILE', repeat('b', 64), public.test_id(1003) || '/' || public.test_id(4) || '.pdf');
    PERFORM set_config('request.jwt.claim.sub', public.test_id(6)::TEXT, true);
    SET LOCAL ROLE authenticated;
    ASSERT public.delete_my_account() ->> 'mode' = 'anonymized';
    RESET ROLE;
    ASSERT (SELECT count(*) = 1 FROM public.next_files_to_clean() WHERE starts_with(name, public.test_id(6) || '/'));
    DELETE FROM public.camps WHERE id = public.test_id(1003);
    ASSERT (SELECT count(*) = 3 FROM public.next_files_to_clean() WHERE starts_with(name, public.test_id(1003) || '/')),
        'The accepted rules file must stay';
END $$;
ROLLBACK;

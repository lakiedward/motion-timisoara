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
    ASSERT NOT EXISTS (SELECT 1 FROM public.test_files());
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
        ASSERT NOT EXISTS (SELECT 1 FROM public.test_files());

        SET CONSTRAINTS ALL DEFERRED;
        SELECT count(*) INTO stored FROM storage.objects;
        SELECT count(*) INTO calls FROM net.http_request_queue;
        ASSERT public.test_delete(1, entry, 1000) = 1;
        SET CONSTRAINTS ALL IMMEDIATE;
        ASSERT (SELECT count(*) FROM net.http_request_queue) = calls + CASE WHEN entry.i = 1 THEN 1 ELSE 0 END, 'One call per transaction';
        ASSERT (SELECT count(*) = CASE entry.kind WHEN 'CAMP' THEN 3 ELSE 4 END
                AND bool_and(split_part(name, '/', 1) = public.test_id(1000 + entry.i)::TEXT
                    AND bucket_id IN (entry.photos, entry.documents))
            FROM public.test_files()), entry.offers;
        DELETE FROM storage.objects file USING (SELECT * FROM public.test_files() LIMIT 2) gone
            WHERE file.bucket_id = gone.bucket_id AND file.name = gone.name;
        ASSERT (SELECT count(*) = CASE entry.kind WHEN 'CAMP' THEN 1 ELSE 2 END FROM public.test_files()), 'The rest must stay queued';
        DELETE FROM storage.objects file USING public.test_files() gone
            WHERE file.bucket_id = gone.bucket_id AND file.name = gone.name;
        ASSERT (SELECT count(*) FROM storage.objects) = stored - CASE entry.kind WHEN 'CAMP' THEN 3 ELSE 4 END;
    END LOOP;

    DELETE FROM public.camp_templates WHERE id = public.test_id(700);
    ASSERT (SELECT count(*) = 1 FROM public.test_files()), 'The file is released with its last use';
    DELETE FROM storage.objects file USING public.test_files() gone
        WHERE file.bucket_id = gone.bucket_id AND file.name = gone.name;
    INSERT INTO storage.objects(bucket_id, name) VALUES ('course-photos', public.test_id(1001) || '/hero/late.jpg');
    ASSERT (SELECT count(*) = 1 FROM public.test_files()), 'A late upload is found';
    UPDATE private.file_cleanup SET requested_at = now() - INTERVAL '8 days', next_at = now();
    ASSERT public.next_files_to_clean(1) ->> 'folders' = '1';
    ASSERT (public.next_files_to_clean(100) ->> 'folders')::INT > 5;
    ASSERT public.next_files_to_clean(100) = '{"folders": 0, "files": []}', 'A folder is checked once per run';
    ASSERT (SELECT attempts = 1 AND next_at = now() + INTERVAL '15 minutes' FROM private.file_cleanup);
    UPDATE private.file_cleanup SET next_at = now();
    ASSERT public.next_files_to_clean(100) -> 'files' = jsonb_build_array(jsonb_build_object('bucket_id', 'course-photos',
        'names', jsonb_build_array(public.test_id(1001) || '/hero/late.jpg')));
    ASSERT (SELECT attempts = 2 AND next_at = now() + INTERVAL '30 minutes' FROM private.file_cleanup);
    UPDATE private.file_cleanup SET attempts = 30, next_at = now();
    PERFORM public.next_files_to_clean(100);
    ASSERT (SELECT next_at = now() + INTERVAL '1 day' FROM private.file_cleanup);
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
    UPDATE public.camps SET hero_photo_storage_path = id || '/moti/cover.jpg' WHERE id = public.test_id(1003);
    FOR entry IN SELECT unnest(ARRAY[public.test_id(1003) || '/moti/other.jpg', public.test_id(1103) || '/moti/cover.jpg']) AS cover LOOP
        BEGIN
            UPDATE public.camps SET hero_photo_storage_path = entry.cover WHERE id = public.test_id(1003);
            refused := false;
        EXCEPTION WHEN check_violation THEN refused := true;
        END;
        ASSERT refused, entry.cover;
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
    ASSERT (SELECT array_agg(name) = ARRAY[public.test_id(3) || '/photo.jpg'] FROM public.test_files());
    UPDATE public.children SET photo_storage_path = NULL WHERE id IN (public.test_id(203), public.test_id(204));
    ASSERT (SELECT count(*) = 2 FROM public.test_files());
    UPDATE public.children SET photo_storage_path = public.test_id(4) || '/photo.jpg' WHERE id = public.test_id(204);
    ASSERT (SELECT count(*) = 1 FROM public.test_files()), 'A photo in use again stays';
    UPDATE public.children SET photo_storage_path = public.test_id(4) || '/' WHERE id = public.test_id(203);
    UPDATE public.children SET photo_storage_path = NULL WHERE id = public.test_id(203);
    ASSERT NOT EXISTS (SELECT 1 FROM private.file_cleanup WHERE starts_with(prefix, public.test_id(4) || '/')
        AND prefix <> public.test_id(4) || '/photo.jpg'), 'Another family folder was queued';

    INSERT INTO storage.objects(bucket_id, name) VALUES ('child-photos', public.test_id(5) || '/old.jpg');
    PERFORM set_config('request.jwt.claim.sub', public.test_id(5)::TEXT, true);
    SET LOCAL ROLE authenticated;
    ASSERT public.delete_my_account() ->> 'mode' = 'deleted';
    RESET ROLE;
    ASSERT (SELECT count(*) = 2 FROM public.test_files() WHERE starts_with(name, public.test_id(5) || '/'));
    INSERT INTO public.checkout_acceptances(user_id, kind, entity_id, enrollment_ids, payment_method, terms_version, terms_sha256,
            rules_source, rules_sha256, rules_file_path)
        VALUES (public.test_id(6), 'CAMP', public.test_id(1003), ARRAY[public.test_id(900)], 'CASH', '1.4', repeat('a', 64),
            'FILE', repeat('b', 64), public.test_id(1003) || '/' || public.test_id(4) || '.pdf');
    PERFORM set_config('request.jwt.claim.sub', public.test_id(6)::TEXT, true);
    SET LOCAL ROLE authenticated;
    ASSERT public.delete_my_account() ->> 'mode' = 'anonymized';
    RESET ROLE;
    ASSERT (SELECT count(*) = 1 FROM public.test_files() WHERE starts_with(name, public.test_id(6) || '/'));
    DELETE FROM public.camps WHERE id = public.test_id(1003);
    ASSERT (SELECT count(*) = 3 FROM public.test_files() WHERE starts_with(name, public.test_id(1003) || '/')),
        'The accepted rules file must stay';
END $$;
ROLLBACK;

BEGIN;
DO $$
DECLARE
    place RECORD;
    rule RECORD;
    form TEXT;
    path TEXT := public.test_id(1103) || '/' || public.test_id(4) || '.pdf';
    item JSONB;
    id UUID;
BEGIN
    SET LOCAL session_replication_role = replica;
    INSERT INTO private.file_cleanup(bucket_id, prefix) VALUES ('camp-rules', public.test_id(1103) || '/');
    DELETE FROM public.camps WHERE camps.id = public.test_id(1103);
    ASSERT (SELECT count(*) = 1 FROM public.test_files() WHERE name = path), 'The rules file is not queued';
    FOR place IN SELECT split_part(entry, '.', 1) AS tbl, split_part(entry, '.', 2) AS col FROM unnest(ARRAY[
        'courses.description', 'activities.description', 'camps.description', 'camps.rules', 'camps.camp_requirements',
        'camps.gallery_json', 'competitions.description', 'competition_routes.description', 'camp_templates.description',
        'camp_templates.rules', 'camp_templates.camp_requirements', 'camp_price_items.description', 'course_photos.caption',
        'activity_photos.caption', 'camp_photos.caption', 'course_announcements.content', 'club_announcements.content',
        'announcement_attachments.url', 'clubs.description', 'clubs.website', 'coach_profiles.bio', 'coach_profiles.avatar_url',
        'profiles.avatar_url', 'locations.description', 'checkout_acceptances.rules_file_path', 'club_announcements.title', 'feedback_answers.liked_text',
        'feedback_answers.change_text', 'feedback_answers.value_text', 'course_ratings.comment', 'coach_ratings.comment']) entry LOOP
        FOR rule IN SELECT conname FROM pg_constraint WHERE conrelid = ('public.' || place.tbl)::REGCLASS AND contype = 'c' LOOP
            EXECUTE format('ALTER TABLE public.%I DROP CONSTRAINT %I', place.tbl, rule.conname);
        END LOOP;
        FOREACH form IN ARRAY ARRAY[path, replace(path, '/', '%2F'), replace(path, '/', '%2f'), replace(path, '/', '%252F'), replace(path, '/', '\/'), upper(path)] LOOP
            SELECT jsonb_object_agg(attname, CASE format_type(atttypid, NULL)
                    WHEN 'uuid' THEN to_jsonb(gen_random_uuid()) WHEN 'jsonb' THEN '[]' WHEN 'boolean' THEN 'true'
                    WHEN 'uuid[]' THEN '[]' WHEN 'text' THEN to_jsonb('x' || gen_random_uuid())
                    WHEN 'character varying' THEN to_jsonb('x'::TEXT) WHEN 'date' THEN to_jsonb(current_date)
                    WHEN 'timestamp with time zone' THEN to_jsonb(now()) WHEN 'time without time zone' THEN to_jsonb('10:00'::TEXT)
                    ELSE '1' END) INTO item
                FROM pg_attribute WHERE attrelid = ('public.' || place.tbl)::REGCLASS AND attnum > 0 AND NOT attisdropped
                  AND attnotnull AND attgenerated = '';
            id := gen_random_uuid();
            item := item || jsonb_build_object('id', id, place.col, 'Vezi https://local.test/storage/v1/object/' || form || '?a=1');
            EXECUTE format('INSERT INTO public.%I (%s) SELECT %s FROM jsonb_populate_record(NULL::public.%I, $1)', place.tbl,
                (SELECT string_agg(quote_ident(key), ', ') FROM jsonb_object_keys(item) key),
                (SELECT string_agg(quote_ident(key), ', ') FROM jsonb_object_keys(item) key), place.tbl) USING item;
            ASSERT NOT EXISTS (SELECT 1 FROM public.test_files() WHERE name = path), place.tbl || '.' || place.col || ' ' || form;
            EXECUTE format('DELETE FROM public.%I WHERE id = $1', place.tbl) USING id;
            ASSERT EXISTS (SELECT 1 FROM public.test_files() WHERE name = path), place.tbl || '.' || place.col;
        END LOOP;
    END LOOP;
END $$;
ROLLBACK;

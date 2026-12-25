CREATE TABLE private.file_cleanup (
    bucket_id TEXT NOT NULL,
    prefix TEXT NOT NULL CHECK (prefix ~ '^[0-9a-f-]{36}/'),
    requested_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    next_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    attempts INTEGER NOT NULL DEFAULT 0,
    PRIMARY KEY (bucket_id, prefix)
);
CREATE INDEX file_cleanup_next_idx ON private.file_cleanup (next_at);
ALTER TABLE private.file_cleanup ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE private.file_cleanup FROM PUBLIC, anon, authenticated;

CREATE VIEW private.file_references AS
    SELECT to_jsonb(item)::TEXT AS body FROM public.courses item
    UNION ALL SELECT to_jsonb(item)::TEXT FROM public.activities item
    UNION ALL SELECT to_jsonb(item)::TEXT FROM public.camps item
    UNION ALL SELECT to_jsonb(item)::TEXT FROM public.competitions item
    UNION ALL SELECT to_jsonb(item)::TEXT FROM public.competition_routes item
    UNION ALL SELECT to_jsonb(item)::TEXT FROM public.camp_templates item
    UNION ALL SELECT to_jsonb(item)::TEXT FROM public.checkout_acceptances item
    UNION ALL SELECT description FROM public.camp_price_items
    UNION ALL SELECT concat_ws(' ', storage_path, caption) FROM public.course_photos
    UNION ALL SELECT concat_ws(' ', storage_path, caption) FROM public.activity_photos
    UNION ALL SELECT concat_ws(' ', storage_path, caption) FROM public.camp_photos
    UNION ALL SELECT storage_path FROM public.competition_route_photos
    UNION ALL SELECT gpx_storage_path_snapshot FROM public.competition_registrations
    UNION ALL SELECT photo_storage_path FROM public.children
    UNION ALL SELECT content FROM public.course_announcements
    UNION ALL SELECT concat_ws(' ', title, content) FROM public.club_announcements
    UNION ALL SELECT concat_ws(' ', url, storage_path) FROM public.announcement_attachments
    UNION ALL SELECT concat_ws(' ', description, website, logo_storage_path, hero_photo_storage_path) FROM public.clubs
    UNION ALL SELECT concat_ws(' ', bio, avatar_url, photo_storage_path) FROM public.coach_profiles
    UNION ALL SELECT avatar_url FROM public.profiles
    UNION ALL SELECT default_photo_storage_path FROM public.sports
    UNION ALL SELECT description FROM public.locations
    UNION ALL SELECT concat_ws(' ', liked_text, change_text, value_text) FROM public.feedback_answers
    UNION ALL SELECT comment FROM public.course_ratings
    UNION ALL SELECT comment FROM public.coach_ratings;
REVOKE ALL ON private.file_references FROM PUBLIC, anon, authenticated;

CREATE FUNCTION private.unused_files(p_bucket TEXT, p_prefix TEXT)
RETURNS TABLE (name TEXT)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
    WITH files AS MATERIALIZED (
        SELECT file.name FROM storage.objects file
        WHERE file.bucket_id = p_bucket AND starts_with(file.name, p_prefix)
    ), used AS MATERIALIZED (
        SELECT replace(replace(replace(lower(body), '%25', '%'), '%2f', '/'), '\', '') AS body FROM private.file_references
        WHERE EXISTS (SELECT 1 FROM files) AND strpos(lower(body), split_part(p_prefix, '/', 1)) > 0
    )
    SELECT files.name FROM files
    WHERE NOT EXISTS (SELECT 1 FROM used WHERE strpos(used.body, lower(files.name)) > 0)
      AND NOT EXISTS (SELECT 1 FROM public.courses WHERE id = public.safe_uuid(split_part(p_prefix, '/', 1)))
      AND NOT EXISTS (SELECT 1 FROM public.activities WHERE id = public.safe_uuid(split_part(p_prefix, '/', 1)))
      AND NOT EXISTS (SELECT 1 FROM public.camps WHERE id = public.safe_uuid(split_part(p_prefix, '/', 1)))
      AND NOT EXISTS (SELECT 1 FROM public.competitions WHERE id = public.safe_uuid(split_part(p_prefix, '/', 1)))
    ORDER BY files.name
$$;
REVOKE ALL ON FUNCTION private.unused_files(TEXT, TEXT) FROM PUBLIC, anon, authenticated;

CREATE FUNCTION public.next_files_to_clean(p_folders INTEGER DEFAULT 20)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_folder private.file_cleanup;
    v_names TEXT[];
    v_files JSONB := '[]';
    v_folders INTEGER := 0;
BEGIN
    FOR v_folder IN SELECT * FROM private.file_cleanup WHERE next_at <= now()
        ORDER BY next_at, bucket_id, prefix LIMIT least(greatest(p_folders, 1), 100) FOR UPDATE SKIP LOCKED
    LOOP
        v_folders := v_folders + 1;
        SELECT array_agg(name) INTO v_names FROM private.unused_files(v_folder.bucket_id, v_folder.prefix);
        IF v_names IS NULL AND v_folder.requested_at < now() - INTERVAL '7 days' AND NOT EXISTS (
            SELECT 1 FROM storage.objects file
            WHERE file.bucket_id = v_folder.bucket_id AND starts_with(file.name, v_folder.prefix)
        ) THEN
            DELETE FROM private.file_cleanup WHERE bucket_id = v_folder.bucket_id AND prefix = v_folder.prefix;
            CONTINUE;
        END IF;
        UPDATE private.file_cleanup SET
                attempts = CASE WHEN v_names IS NULL THEN 0 ELSE v_folder.attempts + 1 END,
                next_at = now() + CASE WHEN v_names IS NULL THEN INTERVAL '1 day'
                    ELSE least(INTERVAL '15 minutes' * power(2, least(v_folder.attempts, 10)), INTERVAL '1 day') END
            WHERE bucket_id = v_folder.bucket_id AND prefix = v_folder.prefix;
        IF v_names IS NOT NULL THEN
            v_files := v_files || jsonb_build_object('bucket_id', v_folder.bucket_id, 'names', v_names);
        END IF;
    END LOOP;
    RETURN jsonb_build_object('folders', v_folders, 'files', v_files);
END;
$$;
REVOKE ALL ON FUNCTION public.next_files_to_clean(INTEGER) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.next_files_to_clean(INTEGER) TO service_role;

CREATE FUNCTION private.request_file_cleanup()
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_key TEXT;
BEGIN
    IF NOT EXISTS (SELECT 1 FROM private.file_cleanup WHERE next_at <= now()) THEN
        RETURN;
    END IF;
    SELECT decrypted_secret INTO v_key FROM vault.decrypted_secrets WHERE name = 'service_role_key' LIMIT 1;
    IF v_key IS NULL THEN
        RAISE WARNING 'Files of deleted offers are not removed: service_role_key is missing from Vault.';
        RETURN;
    END IF;
    PERFORM net.http_post(
        url := 'https://ehdzafadshbaaghzdzdo.supabase.co/functions/v1/clean-deleted-files',
        headers := jsonb_build_object('Content-Type', 'application/json', 'Authorization', 'Bearer ' || v_key),
        body := '{}'::JSONB,
        timeout_milliseconds := 60000
    );
EXCEPTION WHEN OTHERS THEN
    RAISE WARNING 'Files of deleted offers could not be sent for removal: %', SQLSTATE;
END;
$$;
REVOKE ALL ON FUNCTION private.request_file_cleanup() FROM PUBLIC, anon, authenticated;

CREATE FUNCTION private.queue_file_cleanup()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
    IF TG_ARGV[0] = 'file' THEN
        IF OLD.photo_storage_path !~ ('^' || OLD.parent_id::TEXT || '/.') THEN
            RETURN NULL;
        END IF;
        INSERT INTO private.file_cleanup (bucket_id, prefix) VALUES ('child-photos', OLD.photo_storage_path)
            ON CONFLICT (bucket_id, prefix) DO UPDATE SET requested_at = now(), next_at = now(), attempts = 0;
    ELSE
        INSERT INTO private.file_cleanup (bucket_id, prefix)
            SELECT bucket, OLD.id::TEXT || '/' FROM unnest(TG_ARGV) bucket
            ON CONFLICT (bucket_id, prefix) DO UPDATE SET requested_at = now(), next_at = now(), attempts = 0;
    END IF;
    IF current_setting('motion.file_cleanup', true) IS DISTINCT FROM pg_current_xact_id()::TEXT THEN
        PERFORM set_config('motion.file_cleanup', pg_current_xact_id()::TEXT, true);
        PERFORM private.request_file_cleanup();
    END IF;
    RETURN NULL;
END;
$$;
REVOKE ALL ON FUNCTION private.queue_file_cleanup() FROM PUBLIC, anon, authenticated;

CREATE CONSTRAINT TRIGGER courses_clean_files AFTER DELETE ON public.courses DEFERRABLE INITIALLY DEFERRED
    FOR EACH ROW EXECUTE FUNCTION private.queue_file_cleanup('course-photos', 'course-rules');
CREATE CONSTRAINT TRIGGER activities_clean_files AFTER DELETE ON public.activities DEFERRABLE INITIALLY DEFERRED
    FOR EACH ROW EXECUTE FUNCTION private.queue_file_cleanup('activity-photos', 'activity-rules');
CREATE CONSTRAINT TRIGGER camps_clean_files AFTER DELETE ON public.camps DEFERRABLE INITIALLY DEFERRED
    FOR EACH ROW EXECUTE FUNCTION private.queue_file_cleanup('camp-photos', 'camp-rules');
CREATE CONSTRAINT TRIGGER competitions_clean_files AFTER DELETE ON public.competitions DEFERRABLE INITIALLY DEFERRED
    FOR EACH ROW EXECUTE FUNCTION private.queue_file_cleanup('competition-photos', 'competition-routes');
CREATE CONSTRAINT TRIGGER children_clean_photo AFTER DELETE ON public.children DEFERRABLE INITIALLY DEFERRED
    FOR EACH ROW WHEN (OLD.photo_storage_path IS NOT NULL)
    EXECUTE FUNCTION private.queue_file_cleanup('file');
CREATE CONSTRAINT TRIGGER children_clean_old_photo AFTER UPDATE OF photo_storage_path ON public.children
    DEFERRABLE INITIALLY DEFERRED
    FOR EACH ROW WHEN (OLD.photo_storage_path IS NOT NULL AND NEW.photo_storage_path IS DISTINCT FROM OLD.photo_storage_path)
    EXECUTE FUNCTION private.queue_file_cleanup('file');
CREATE CONSTRAINT TRIGGER profiles_clean_photos AFTER DELETE ON public.profiles DEFERRABLE INITIALLY DEFERRED
    FOR EACH ROW EXECUTE FUNCTION private.queue_file_cleanup('child-photos');
CREATE CONSTRAINT TRIGGER profiles_clean_deleted_photos AFTER UPDATE OF deleted_at ON public.profiles
    DEFERRABLE INITIALLY DEFERRED
    FOR EACH ROW WHEN (OLD.deleted_at IS NULL AND NEW.deleted_at IS NOT NULL)
    EXECUTE FUNCTION private.queue_file_cleanup('child-photos');

INSERT INTO private.file_cleanup (bucket_id, prefix)
SELECT DISTINCT file.bucket_id, split_part(file.name, '/', 1) || '/'
FROM storage.objects file
CROSS JOIN LATERAL (SELECT public.safe_uuid(split_part(file.name, '/', 1)) AS id) folder
WHERE folder.id IS NOT NULL AND file.name LIKE '%/%' AND CASE
    WHEN file.bucket_id IN ('course-photos', 'course-rules')
        THEN NOT EXISTS (SELECT 1 FROM public.courses WHERE id = folder.id)
    WHEN file.bucket_id IN ('activity-photos', 'activity-rules')
        THEN NOT EXISTS (SELECT 1 FROM public.activities WHERE id = folder.id)
    WHEN file.bucket_id IN ('camp-photos', 'camp-rules')
        THEN NOT EXISTS (SELECT 1 FROM public.camps WHERE id = folder.id)
    WHEN file.bucket_id IN ('competition-photos', 'competition-routes')
        THEN NOT EXISTS (SELECT 1 FROM public.competitions WHERE id = folder.id)
    WHEN file.bucket_id = 'child-photos'
        THEN NOT EXISTS (SELECT 1 FROM public.profiles WHERE id = folder.id AND deleted_at IS NULL)
    ELSE false END;
INSERT INTO private.file_cleanup (bucket_id, prefix)
SELECT file.bucket_id, file.name
FROM storage.objects file
JOIN public.profiles parent ON parent.id = public.safe_uuid(split_part(file.name, '/', 1)) AND parent.deleted_at IS NULL
WHERE file.bucket_id = 'child-photos' AND file.name ~ '^[0-9a-f-]{36}/.' AND file.created_at < now() - INTERVAL '1 day'
  AND NOT EXISTS (SELECT 1 FROM public.children WHERE photo_storage_path = file.name);

ALTER TABLE public.courses ADD CONSTRAINT courses_hero_folder_ck
    CHECK (hero_photo_storage_path ~ ('^' || id::TEXT || '/(hero|gallery)/[^/]+$'));
ALTER TABLE public.activities ADD CONSTRAINT activities_hero_folder_ck
    CHECK (hero_photo_storage_path ~ ('^' || id::TEXT || '/(hero|gallery)/[^/]+$'));
ALTER TABLE public.camps ADD CONSTRAINT camps_hero_folder_ck
    CHECK (hero_photo_storage_path ~ ('^' || id::TEXT || '/((hero|gallery)/[^/]+|moti/cover\.jpg)$'));
ALTER TABLE public.course_photos ADD CONSTRAINT course_photos_folder_ck
    CHECK (storage_path ~ ('^' || course_id::TEXT || '/gallery/[^/]+$'));
ALTER TABLE public.camp_photos ADD CONSTRAINT camp_photos_folder_ck
    CHECK (storage_path ~ ('^' || camp_id::TEXT || '/gallery/[^/]+$'));

SELECT cron.schedule('clean-deleted-files', '*/15 * * * *', 'SELECT private.request_file_cleanup()');

NOTIFY pgrst, 'reload schema';

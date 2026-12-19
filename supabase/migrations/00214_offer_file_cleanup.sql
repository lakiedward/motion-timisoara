CREATE TABLE private.file_cleanup (
    bucket_id TEXT NOT NULL,
    prefix TEXT NOT NULL CHECK (prefix ~ '^[0-9a-f-]{36}/'),
    requested_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    PRIMARY KEY (bucket_id, prefix)
);
ALTER TABLE private.file_cleanup ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE private.file_cleanup FROM PUBLIC, anon, authenticated;

CREATE FUNCTION private.file_in_use(p_name TEXT)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
    SELECT EXISTS (SELECT 1 FROM public.courses WHERE p_name IN (hero_photo_storage_path, rules_file_storage_path)
            OR strpos(description, p_name) > 0)
        OR EXISTS (SELECT 1 FROM public.activities WHERE p_name IN (hero_photo_storage_path, rules_file_storage_path)
            OR strpos(description, p_name) > 0)
        OR EXISTS (SELECT 1 FROM public.camps WHERE p_name IN (hero_photo_storage_path, rules_file_storage_path)
            OR strpos(concat_ws(' ', description, rules, gallery_json), p_name) > 0)
        OR EXISTS (SELECT 1 FROM public.competitions WHERE hero_photo_storage_path = p_name
            OR strpos(description, p_name) > 0)
        OR EXISTS (SELECT 1 FROM public.camp_templates WHERE strpos(concat_ws(' ', description, rules), p_name) > 0)
        OR EXISTS (SELECT 1 FROM public.course_photos WHERE storage_path = p_name)
        OR EXISTS (SELECT 1 FROM public.activity_photos WHERE storage_path = p_name)
        OR EXISTS (SELECT 1 FROM public.camp_photos WHERE storage_path = p_name)
        OR EXISTS (SELECT 1 FROM public.competition_routes WHERE gpx_storage_path = p_name)
        OR EXISTS (SELECT 1 FROM public.competition_route_photos WHERE storage_path = p_name)
        OR EXISTS (SELECT 1 FROM public.competition_registrations WHERE gpx_storage_path_snapshot = p_name)
        OR EXISTS (SELECT 1 FROM public.checkout_acceptances WHERE rules_file_path = p_name)
        OR EXISTS (SELECT 1 FROM public.children WHERE photo_storage_path = p_name)
$$;
REVOKE ALL ON FUNCTION private.file_in_use(TEXT) FROM PUBLIC, anon, authenticated;

CREATE FUNCTION public.next_files_to_clean(p_limit INTEGER DEFAULT 100)
RETURNS TABLE (bucket_id TEXT, name TEXT)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
    SELECT DISTINCT file.bucket_id, file.name
    FROM private.file_cleanup cleanup
    JOIN storage.objects file ON file.bucket_id = cleanup.bucket_id AND starts_with(file.name, cleanup.prefix)
    CROSS JOIN LATERAL (SELECT public.safe_uuid(split_part(cleanup.prefix, '/', 1)) AS id) folder
    WHERE NOT private.file_in_use(file.name)
      AND NOT EXISTS (SELECT 1 FROM public.courses WHERE id = folder.id)
      AND NOT EXISTS (SELECT 1 FROM public.activities WHERE id = folder.id)
      AND NOT EXISTS (SELECT 1 FROM public.camps WHERE id = folder.id)
      AND NOT EXISTS (SELECT 1 FROM public.competitions WHERE id = folder.id)
    ORDER BY file.bucket_id, file.name
    LIMIT least(greatest(p_limit, 1), 1000)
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
    IF NOT EXISTS (SELECT 1 FROM public.next_files_to_clean(1)) THEN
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
            ON CONFLICT (bucket_id, prefix) DO UPDATE SET requested_at = now();
    ELSE
        INSERT INTO private.file_cleanup (bucket_id, prefix)
            SELECT bucket, OLD.id::TEXT || '/' FROM unnest(TG_ARGV) bucket
            ON CONFLICT (bucket_id, prefix) DO UPDATE SET requested_at = now();
    END IF;
    IF current_setting('motion.file_cleanup', true) IS DISTINCT FROM pg_current_xact_id()::TEXT
        AND EXISTS (SELECT 1 FROM public.next_files_to_clean(1)) THEN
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

CREATE FUNCTION private.run_file_cleanup()
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
    DELETE FROM private.file_cleanup cleanup
        WHERE requested_at < now() - INTERVAL '7 days'
          AND NOT EXISTS (SELECT 1 FROM storage.objects file
              WHERE file.bucket_id = cleanup.bucket_id AND starts_with(file.name, cleanup.prefix));
    PERFORM private.request_file_cleanup();
END;
$$;
REVOKE ALL ON FUNCTION private.run_file_cleanup() FROM PUBLIC, anon, authenticated;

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

ALTER TABLE public.courses ADD CONSTRAINT courses_hero_folder_ck
    CHECK (hero_photo_storage_path ~ ('^' || id::TEXT || '/(hero|gallery)/[^/]+$'));
ALTER TABLE public.activities ADD CONSTRAINT activities_hero_folder_ck
    CHECK (hero_photo_storage_path ~ ('^' || id::TEXT || '/(hero|gallery)/[^/]+$'));
ALTER TABLE public.camps ADD CONSTRAINT camps_hero_folder_ck
    CHECK (hero_photo_storage_path ~ ('^' || id::TEXT || '/(hero|gallery)/[^/]+$'));
ALTER TABLE public.course_photos ADD CONSTRAINT course_photos_folder_ck
    CHECK (storage_path ~ ('^' || course_id::TEXT || '/gallery/[^/]+$'));
ALTER TABLE public.camp_photos ADD CONSTRAINT camp_photos_folder_ck
    CHECK (storage_path ~ ('^' || camp_id::TEXT || '/gallery/[^/]+$'));

DO $migration$
DECLARE
    target REGPROCEDURE;
    source TEXT;
BEGIN
    FOREACH target IN ARRAY ARRAY['public.record_attendance_transaction(uuid,jsonb)',
        'public.entrance_checkin(text,uuid,uuid,uuid)']::REGPROCEDURE[] LOOP
        source := pg_get_functiondef(target);
        IF array_length(string_to_array(source, 'FOR SHARE OF o, c;'), 1) IS DISTINCT FROM 2 THEN
            RAISE EXCEPTION 'Funcția % diferă de cea verificată; revizuiește migrația 00214', target;
        END IF;
        EXECUTE replace(source, 'FOR SHARE OF o, c;', 'FOR SHARE OF c, o;');
    END LOOP;
END;
$migration$;

SELECT cron.schedule('clean-deleted-files', '*/15 * * * *', 'SELECT private.run_file_cleanup()');

NOTIFY pgrst, 'reload schema';

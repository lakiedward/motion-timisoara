DO $migration$
DECLARE
    patch RECORD;
    source TEXT;
BEGIN
    IF strpos(pg_get_functiondef('public.save_enrollment_batch(uuid,text,uuid,text,jsonb,jsonb)'::REGPROCEDURE), 'depositMode') = 0 THEN
        RAISE EXCEPTION 'Migrația 00230 se aplică după 00203';
    END IF;
    IF strpos(pg_get_functiondef('public.delete_my_account()'::REGPROCEDURE), 'ORDER BY id FOR NO KEY UPDATE') = 0 THEN
        RAISE EXCEPTION 'Migrația 00230 se aplică după 00229';
    END IF;
    FOR patch IN
        SELECT signature, replace(old_text, chr(13), '') AS old_text, replace(new_text, chr(13), '') AS new_text
        FROM (VALUES
            ('public.save_enrollment_batch(uuid,text,uuid,text,jsonb,jsonb)'::REGPROCEDURE,
                $$WHERE id = p_parent_id AND role = 'PARENT' FOR SHARE;$$,
                $$WHERE id = p_parent_id AND role = 'PARENT' AND deleted_at IS NULL FOR SHARE;$$),
            ('public.record_activity_attendance(uuid,uuid[],text,boolean)'::REGPROCEDURE,
                $$    FOREACH v_child IN ARRAY p_child_ids LOOP$$,
                $$    PERFORM 1 FROM public.children WHERE id = ANY (p_child_ids) ORDER BY id FOR SHARE;
    FOREACH v_child IN ARRAY p_child_ids LOOP$$),
            ('public.set_child_health_consent(uuid,boolean,text)'::REGPROCEDURE,
                $$    IF v_user IS NULL OR NOT EXISTS (
        SELECT 1 FROM public.profiles
        WHERE id = v_user AND enabled AND deleted_at IS NULL
    ) THEN$$,
                $$    PERFORM 1 FROM public.profiles
    WHERE id = v_user AND enabled AND deleted_at IS NULL FOR SHARE;
    IF NOT FOUND THEN$$)
        ) AS patches(signature, old_text, new_text)
    LOOP
        source := replace(pg_get_functiondef(patch.signature), chr(13), '');
        IF array_length(string_to_array(source, patch.old_text), 1) IS DISTINCT FROM 2 THEN
            RAISE EXCEPTION 'Funcția % diferă de cea verificată; revizuiește migrația 00230', patch.signature;
        END IF;
        EXECUTE replace(source, patch.old_text, patch.new_text);
    END LOOP;
END;
$migration$;

NOTIFY pgrst, 'reload schema';

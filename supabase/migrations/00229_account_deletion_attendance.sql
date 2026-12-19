DO $migration$
DECLARE
    source TEXT := replace(pg_get_functiondef('public.delete_my_account()'::REGPROCEDURE), chr(13), '');
    anchor CONSTANT TEXT := 'FROM public.children WHERE parent_id = v_user;';
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_attribute WHERE attrelid = 'public.payments'::REGCLASS
        AND attname = 'deposit_paid_at' AND NOT attisdropped) THEN
        RAISE EXCEPTION 'Migrația 00229 se aplică după 00203';
    END IF;
    IF array_length(string_to_array(source, anchor), 1) IS DISTINCT FROM 2 THEN
        RAISE EXCEPTION 'Funcția delete_my_account diferă de cea verificată; revizuiește migrația 00229';
    END IF;
    EXECUTE replace(source, anchor, replace('FROM public.children WHERE parent_id = v_user;
    PERFORM 1 FROM public.children WHERE id = ANY (v_children) ORDER BY id FOR NO KEY UPDATE;', chr(13), ''));
END;
$migration$;

NOTIFY pgrst, 'reload schema';

ALTER TABLE auth.users ADD COLUMN IF NOT EXISTS phone TEXT;
CREATE FUNCTION public.test_id(i INT) RETURNS UUID LANGUAGE sql IMMUTABLE AS $$ SELECT md5(i::TEXT)::UUID $$;
CREATE FUNCTION public.test_write(actor INT, caller TEXT, statement TEXT) RETURNS TEXT LANGUAGE plpgsql AS $$
DECLARE changed INT;
BEGIN
    PERFORM set_config('request.jwt.claim.sub', public.test_id(actor)::TEXT, true);
    EXECUTE format('SET LOCAL ROLE %I', caller);
    EXECUTE statement;
    GET DIAGNOSTICS changed = ROW_COUNT;
    RESET ROLE;
    RETURN changed;
EXCEPTION WHEN OTHERS THEN
    RESET ROLE;
    RETURN SQLSTATE;
END $$;
SET session_replication_role = replica;
INSERT INTO auth.users(id, email) SELECT public.test_id(i), 'p' || i || '@local.test' FROM generate_series(1, 6) i;
INSERT INTO public.profiles(id, email, name, role, enabled)
SELECT public.test_id(i), 'p' || i || '@local.test', 'Nume ' || i,
    CASE i WHEN 2 THEN 'COACH' WHEN 3 THEN 'CLUB' WHEN 4 THEN 'ADMIN' ELSE 'PARENT' END, i <> 5
FROM generate_series(1, 5) i;
SET session_replication_role = origin;

\set ON_ERROR_STOP on
\o /dev/null
BEGIN;
CREATE SCHEMA IF NOT EXISTS auth;
CREATE TABLE IF NOT EXISTS auth.users (id UUID PRIMARY KEY);
CREATE OR REPLACE FUNCTION auth.uid() RETURNS UUID LANGUAGE sql STABLE AS $$
    SELECT nullif(current_setting('request.jwt.claim.sub', true), '')::UUID
$$;
GRANT USAGE ON SCHEMA public, auth TO anon, authenticated, service_role;
\i /tmp/migrations/00001_schema.sql
ALTER TABLE public.club_invitation_codes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.clubs ENABLE ROW LEVEL SECURITY;
\i /tmp/migrations/00168_preview_club_invitation.sql

CREATE FUNCTION public.test_uuid(v INTEGER) RETURNS UUID LANGUAGE sql IMMUTABLE AS $$
    SELECT ('00000000-0000-0000-0000-' || lpad(v::TEXT,12,'0'))::UUID
$$;
CREATE FUNCTION public.test_assert(ok BOOLEAN, label TEXT) RETURNS VOID LANGUAGE plpgsql AS $$
BEGIN IF ok IS DISTINCT FROM true THEN RAISE EXCEPTION '%', label; END IF; END;
$$;
GRANT EXECUTE ON FUNCTION public.test_assert(BOOLEAN, TEXT) TO anon, authenticated;

INSERT INTO auth.users(id) VALUES (public.test_uuid(1)), (public.test_uuid(2));
INSERT INTO public.profiles(id, email, name, role) VALUES
    (public.test_uuid(1), 'club@test.invalid', 'Club Owner', 'CLUB'),
    (public.test_uuid(2), 'coach@test.invalid', 'Coach', 'COACH');
INSERT INTO public.clubs(id, owner_user_id, name) VALUES
    (public.test_uuid(10), public.test_uuid(1), 'Triatlon Test Club');
INSERT INTO public.club_invitation_codes(code, club_id, created_by_user_id, max_uses, current_uses, expires_at) VALUES
    ('VALI-D234', public.test_uuid(10), public.test_uuid(1), 1, 0, now() + interval '14 days'),
    ('OPEN-NOEX', public.test_uuid(10), public.test_uuid(1), 3, 1, NULL),
    ('USED-UP23', public.test_uuid(10), public.test_uuid(1), 1, 1, now() + interval '14 days'),
    ('OLD-CODE2', public.test_uuid(10), public.test_uuid(1), 1, 0, now() - interval '1 minute'),
    ('OLD-USED2', public.test_uuid(10), public.test_uuid(1), 1, 1, now() - interval '1 minute');
COMMIT;

SET ROLE anon;
SELECT public.test_assert(public.preview_club_invitation('VALI-D234') =
    '{"status":"valid","clubName":"Triatlon Test Club"}'::jsonb, 'valid code shows only status and club name');
SELECT public.test_assert(public.preview_club_invitation('  VALI-D234  ') ->> 'status' = 'valid', 'code is trimmed');
SELECT public.test_assert(public.preview_club_invitation('OPEN-NOEX') ->> 'status' = 'valid', 'code without expiry and spare uses is valid');
SELECT public.test_assert(public.preview_club_invitation('USED-UP23') ->> 'status' = 'used', 'exhausted code is used');
SELECT public.test_assert(public.preview_club_invitation('OLD-CODE2') ->> 'status' = 'expired', 'past expiry is expired');
SELECT public.test_assert(public.preview_club_invitation('OLD-USED2') ->> 'status' = 'expired', 'expiry wins over use count');
SELECT public.test_assert(public.preview_club_invitation('NOPE-NOPE') =
    '{"status":"invalid","clubName":null}'::jsonb, 'unknown code reveals no club');
SELECT public.test_assert(public.preview_club_invitation('vali-d234') ->> 'status' = 'invalid', 'codes stay case sensitive like redemption');
SELECT public.test_assert(public.preview_club_invitation(NULL) ->> 'status' = 'invalid', 'null code is invalid');
SELECT public.test_assert(public.preview_club_invitation('ABC') ->> 'status' = 'invalid', 'too short code is invalid');
SELECT public.test_assert(public.preview_club_invitation(repeat('A', 129)) ->> 'status' = 'invalid', 'too long code is invalid');
SELECT public.test_assert(
    (SELECT count(*) FROM jsonb_object_keys(public.preview_club_invitation('VALI-D234'))) = 2,
    'preview returns exactly two keys');
DO $$
DECLARE v_rows BIGINT;
BEGIN
    BEGIN
        SELECT count(*) INTO v_rows FROM public.club_invitation_codes;
    EXCEPTION WHEN insufficient_privilege THEN v_rows := 0;
    END;
    IF v_rows <> 0 THEN RAISE EXCEPTION 'anon must not read club_invitation_codes directly'; END IF;
END;
$$;
RESET ROLE;

SET ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', public.test_uuid(2)::TEXT, false);
SELECT public.test_assert(public.preview_club_invitation('VALI-D234') ->> 'clubName' = 'Triatlon Test Club', 'signed-in coach sees the club name');
RESET ROLE;

SELECT public.test_assert(
    (SELECT current_uses FROM public.club_invitation_codes WHERE code = 'VALI-D234') = 0,
    'preview never consumes a use');
SELECT public.test_assert(
    NOT has_function_privilege('public', 'public.preview_club_invitation(text)', 'EXECUTE'),
    'PUBLIC has no direct grant');
SELECT public.test_assert(
    (SELECT prosecdef AND proconfig @> ARRAY['search_path=""'] FROM pg_proc
     WHERE oid = 'public.preview_club_invitation(text)'::regprocedure),
    'definer function pins an empty search_path');
\o
SELECT 'All club invitation preview SQL tests passed.' AS result;

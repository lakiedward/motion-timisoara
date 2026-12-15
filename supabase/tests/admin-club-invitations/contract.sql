\set ON_ERROR_STOP on
\set QUIET on
\o /dev/null
SET client_min_messages = warning;

CREATE FUNCTION public.test_uuid(v INTEGER) RETURNS UUID LANGUAGE sql IMMUTABLE AS $$
    SELECT ('00000000-0000-0000-0000-' || lpad(v::TEXT, 12, '0'))::UUID
$$;
CREATE TABLE public.test_results (label TEXT PRIMARY KEY);
GRANT SELECT, INSERT ON public.test_results TO anon, authenticated, service_role;
CREATE FUNCTION public.test_assert(ok BOOLEAN, label TEXT) RETURNS VOID LANGUAGE plpgsql AS $$
BEGIN
    IF ok IS DISTINCT FROM true THEN RAISE EXCEPTION 'FAILED: %', label; END IF;
    INSERT INTO public.test_results VALUES (label);
END;
$$;
CREATE FUNCTION public.test_error(p_sql TEXT) RETURNS TEXT LANGUAGE plpgsql AS $$
BEGIN
    EXECUTE p_sql;
    RETURN 'OK';
EXCEPTION WHEN OTHERS THEN
    RETURN SQLERRM || '/' || SQLSTATE;
END;
$$;
CREATE FUNCTION public.test_act_as(p_user INTEGER) RETURNS VOID LANGUAGE sql AS $$
    SELECT set_config('request.jwt.claim.sub', public.test_uuid(p_user)::TEXT, false),
        set_config('request.jwt.claims', jsonb_build_object('sub', public.test_uuid(p_user), 'role', 'authenticated')::TEXT, false);
$$;
CREATE FUNCTION public.test_log_count(p_action TEXT) RETURNS BIGINT LANGUAGE sql SECURITY DEFINER SET search_path = '' AS $$
    SELECT count(*) FROM public.audit_logs WHERE action = p_action
$$;
CREATE FUNCTION public.test_expires(p_id INTEGER) RETURNS TIMESTAMPTZ LANGUAGE sql SECURITY DEFINER SET search_path = '' AS $$
    SELECT expires_at FROM public.club_invitation_codes WHERE id = public.test_uuid(p_id)
$$;
CREATE FUNCTION public.test_state(p_id INTEGER) RETURNS TEXT LANGUAGE sql AS $$
    SELECT status FROM public.admin_club_invitations(true) WHERE id = public.test_uuid(p_id)
$$;
GRANT EXECUTE ON FUNCTION public.test_uuid(INTEGER), public.test_assert(BOOLEAN, TEXT), public.test_error(TEXT),
    public.test_act_as(INTEGER), public.test_log_count(TEXT), public.test_expires(INTEGER),
    public.test_state(INTEGER) TO anon, authenticated, service_role;

SET session_replication_role = replica;
INSERT INTO auth.users (id, email)
    SELECT public.test_uuid(v), 'user-' || v || '@local.test' FROM generate_series(1, 5) v;
INSERT INTO public.profiles (id, email, name, role, enabled, deleted_at) VALUES
    (public.test_uuid(1), 'user-1@local.test', 'Admin Unu', 'ADMIN', true, NULL),
    (public.test_uuid(2), 'user-2@local.test', 'Club Doi', 'CLUB', true, NULL),
    (public.test_uuid(3), 'user-3@local.test', 'Antrenor Trei', 'COACH', true, NULL),
    (public.test_uuid(4), 'user-4@local.test', 'Admin Dezactivat', 'ADMIN', false, NULL),
    (public.test_uuid(5), 'user-5@local.test', 'Antrenor Cinci', 'COACH', true, NULL);
INSERT INTO public.coach_profiles (id, user_id) VALUES
    (public.test_uuid(103), public.test_uuid(3)), (public.test_uuid(105), public.test_uuid(5));
INSERT INTO public.clubs (id, owner_user_id, name, approved_at) VALUES
    (public.test_uuid(100), public.test_uuid(2), 'Club Test', now());
INSERT INTO public.club_invitation_codes (id, code, club_id, created_by_user_id, max_uses, current_uses, expires_at, created_at) VALUES
    (public.test_uuid(10), 'ACTV-AAAA', public.test_uuid(100), public.test_uuid(2), 1, 0, now() + interval '14 days', now() - interval '1 hour'),
    (public.test_uuid(11), 'OPEN-BBBB', public.test_uuid(100), public.test_uuid(2), 5, 1, NULL, now() - interval '2 hours'),
    (public.test_uuid(12), 'USED-CCCC', public.test_uuid(100), public.test_uuid(2), 1, 1, now() + interval '14 days', now() - interval '3 hours'),
    (public.test_uuid(13), 'OLDX-DDDD', public.test_uuid(100), public.test_uuid(2), 1, 0, now() - interval '1 day', now() - interval '20 days'),
    (public.test_uuid(14), 'NEGU-EEEE', public.test_uuid(100), public.test_uuid(2), 1, -1, NULL, now() - interval '4 hours');
SET session_replication_role = origin;

SET ROLE authenticated;

SELECT public.test_act_as(1);
SELECT public.test_assert((SELECT array_agg(code ORDER BY created_at DESC) FROM public.admin_club_invitations())
    = ARRAY['ACTV-AAAA', 'OPEN-BBBB'], 'the default list holds only active codes, newest first');
SELECT public.test_assert((SELECT count(*) FROM public.admin_club_invitations(true)) = 5, 'the full list holds every code');
SELECT public.test_assert(public.test_state(12) = 'used' AND public.test_state(13) = 'expired' AND public.test_state(14) = 'used',
    'used, expired and corrupt-count codes get their state');
SELECT public.test_assert((SELECT club_name = 'Club Test' AND created_by_name = 'Club Doi' AND max_uses = 1 AND current_uses = 0
    FROM public.admin_club_invitations() WHERE code = 'ACTV-AAAA'), 'each row names the club and the creator');

SELECT public.test_assert(public.admin_revoke_club_invitation(public.test_uuid(10)), 'an admin revokes an active code');
SELECT public.test_assert(public.test_expires(10) <= clock_timestamp(), 'revoking ends the code now');
SELECT public.test_assert(public.test_state(10) = 'revoked', 'the list shows the code as revoked');
SELECT public.test_assert((SELECT revoked_at IS NOT NULL FROM public.admin_club_invitations(true) WHERE code = 'ACTV-AAAA'),
    'the list gives the revocation time');
SELECT public.test_assert(public.test_log_count('club_invitation.revoke') = 1, 'the revocation is recorded once');
SELECT public.test_assert(public.test_log_count('club_invitation_codes.update') = 0, 'no duplicate generic update row');
SELECT public.test_assert((SELECT actor_name = 'Admin Unu' AND entity_id = public.test_uuid(10)
    FROM public.admin_audit_log(p_entity_type => 'club_invitation_codes') LIMIT 1), 'the log names the admin and the code');
SELECT public.test_assert(NOT public.admin_revoke_club_invitation(public.test_uuid(10)), 'revoking again changes nothing');
SELECT public.test_assert(NOT public.admin_revoke_club_invitation(public.test_uuid(12)), 'a used code is left as it is');
SELECT public.test_assert(NOT public.admin_revoke_club_invitation(public.test_uuid(13)), 'an expired code is left as it is');
SELECT public.test_assert(public.test_log_count('club_invitation.revoke') = 1, 'no-op revocations are not recorded');
SELECT public.test_assert(public.test_error($$SELECT public.admin_revoke_club_invitation(public.test_uuid(999))$$) LIKE '%/P0002',
    'an unknown code is reported');

SELECT public.test_act_as(3);
SELECT public.test_assert(public.test_error($$SELECT public.join_club_by_invitation('ACTV-AAAA')$$) LIKE 'INVITATION_EXPIRED/%',
    'a revoked link no longer joins the club');
SELECT public.test_assert(public.preview_club_invitation('ACTV-AAAA') ->> 'status' = 'expired', 'the invitation page shows it expired');
SELECT public.test_assert(public.test_error($$SELECT * FROM public.admin_club_invitations()$$) LIKE '%/42501', 'a coach cannot list codes');
SELECT public.test_assert(public.test_error($$SELECT public.admin_revoke_club_invitation(public.test_uuid(11))$$) LIKE '%/42501',
    'a coach cannot revoke codes');

SELECT public.test_act_as(2);
SELECT public.test_assert(public.test_error($$SELECT * FROM public.admin_club_invitations()$$) LIKE '%/42501', 'a club cannot use the admin list');
SELECT public.test_assert(public.test_error($$SELECT public.admin_revoke_club_invitation(public.test_uuid(11))$$) LIKE '%/42501',
    'a club cannot use the admin revocation');

SELECT public.test_act_as(4);
SELECT public.test_assert(public.test_error($$SELECT public.admin_revoke_club_invitation(public.test_uuid(11))$$) LIKE '%/42501',
    'a disabled admin cannot revoke');

SELECT public.test_act_as(5);
SELECT public.test_assert((public.join_club_by_invitation('OPEN-BBBB') ->> 'alreadyMember') = 'false', 'an untouched code still works');
RESET ROLE;

SET ROLE anon;
SELECT public.test_assert(public.test_error($$SELECT * FROM public.admin_club_invitations()$$) LIKE '%/42501', 'anon cannot list codes');
RESET ROLE;

\o
SELECT 'admin club invitations: ' || count(*) || ' checks passed' FROM public.test_results;

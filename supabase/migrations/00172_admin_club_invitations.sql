-- Admin view and revocation of club coach invitation codes
-- (spec 2026-12-15-admin-club-invitations.md, depends on 00170_admin_audit_log.sql).
--
-- Clubs share invitation links (/invitatie/:code, 1 use, 14 days). The admin
-- could read and edit the codes through RLS but had no screen and no audited
-- way to stop a leaked link. Revoking ends the code now by setting
-- expires_at = now(): join_club_by_invitation, redeem_coach_invitation and
-- preview_club_invitation already refuse expired codes, so no access rule of
-- the invitation feature changes. The revocation is recorded as the named
-- action club_invitation.revoke, which the list uses to tell a revoked code
-- from one that simply ran out of time.

CREATE OR REPLACE FUNCTION public.admin_club_invitations(p_include_inactive BOOLEAN DEFAULT false)
RETURNS TABLE (
    id UUID,
    code TEXT,
    club_id UUID,
    club_name TEXT,
    created_by_name TEXT,
    created_at TIMESTAMPTZ,
    max_uses INTEGER,
    current_uses INTEGER,
    expires_at TIMESTAMPTZ,
    status TEXT,
    revoked_at TIMESTAMPTZ
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
    IF (SELECT public.get_my_role()) IS DISTINCT FROM 'ADMIN' THEN
        RAISE EXCEPTION 'Doar administratorii pot vedea codurile cluburilor' USING ERRCODE = '42501';
    END IF;

    RETURN QUERY
        WITH codes AS (
            SELECT ic.*,
                   (SELECT max(l.timestamp) FROM public.audit_logs l
                     WHERE l.target_entity_id = ic.id
                       AND l.action = 'club_invitation.revoke') AS revoked
              FROM public.club_invitation_codes ic
        ), states AS (
            SELECT c.*,
                   CASE
                       WHEN c.revoked IS NOT NULL THEN 'revoked'
                       WHEN c.expires_at IS NOT NULL AND c.expires_at <= clock_timestamp() THEN 'expired'
                       WHEN c.max_uses <= 0 OR c.current_uses < 0 OR c.current_uses >= c.max_uses THEN 'used'
                       ELSE 'active'
                   END AS state
              FROM codes c
        )
        SELECT s.id, s.code, s.club_id, cl.name, p.name, s.created_at, s.max_uses, s.current_uses,
               s.expires_at, s.state, s.revoked
          FROM states s
          JOIN public.clubs cl ON cl.id = s.club_id
          LEFT JOIN public.profiles p ON p.id = s.created_by_user_id
         WHERE p_include_inactive OR s.state = 'active'
         ORDER BY s.created_at DESC, s.id DESC
         LIMIT 500;
END;
$$;
REVOKE ALL ON FUNCTION public.admin_club_invitations(BOOLEAN) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_club_invitations(BOOLEAN) TO authenticated;

CREATE OR REPLACE FUNCTION public.admin_revoke_club_invitation(p_id UUID)
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_code public.club_invitation_codes;
BEGIN
    IF (SELECT public.get_my_role()) IS DISTINCT FROM 'ADMIN' THEN
        RAISE EXCEPTION 'Doar administratorii pot anula codurile cluburilor' USING ERRCODE = '42501';
    END IF;

    SELECT * INTO v_code FROM public.club_invitation_codes WHERE id = p_id FOR UPDATE;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Codul nu există' USING ERRCODE = 'P0002';
    END IF;

    IF (v_code.expires_at IS NOT NULL AND v_code.expires_at <= clock_timestamp())
        OR v_code.max_uses <= 0 OR v_code.current_uses < 0 OR v_code.current_uses >= v_code.max_uses THEN
        RETURN false;
    END IF;

    PERFORM set_config('motion.audit_explicit', 'on', true);
    UPDATE public.club_invitation_codes SET expires_at = clock_timestamp() WHERE id = p_id;
    PERFORM set_config('motion.audit_explicit', 'off', true);

    PERFORM private.write_admin_audit(
        (SELECT auth.uid()), 'club_invitation.revoke', 'club_invitation_codes', p_id,
        jsonb_build_object('club_id', v_code.club_id)
    );
    RETURN true;
END;
$$;
REVOKE ALL ON FUNCTION public.admin_revoke_club_invitation(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_revoke_club_invitation(UUID) TO authenticated;

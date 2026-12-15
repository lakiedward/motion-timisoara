-- Admin can reject a pending club or withdraw a club's approval, with a reason (#509, decision of
-- the project lead on 2026-12-15). Spec: docs/superpowers/specs/2026-12-15-admin-club-rejection.md
--
-- public.clubs gets rejected_at, rejected_by, rejection_reason (10-500 characters) and rejection_kind
-- (REJECTED for a pending club, WITHDRAWN for a club whose approval was withdrawn). Like approved_*
-- only an active ADMIN or the service role may write them (guard_club_approval). The columns get no
-- column SELECT grant: the owner reads them through my_club() (SETOF public.clubs), the admin through
-- admin_clubs().
--
-- public.reject_club(club, reason)     pending club -> rejected, writes club.reject
-- public.unapprove_club(club, reason)  approved club -> approved_at NULL + WITHDRAWN, writes club.unapprove
-- public.approve_club(club)            unchanged rule, now also clears a rejection
--
-- Withdrawing approval hides the club page and blocks new offers (guard_pending_club_content), as for
-- any club without approval. Offers that already exist keep their visibility here: offer_listed() is
-- an access rule and changes in a separate PR.

ALTER TABLE public.clubs
    ADD COLUMN rejected_at TIMESTAMPTZ,
    ADD COLUMN rejected_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
    ADD COLUMN rejection_reason TEXT,
    ADD COLUMN rejection_kind TEXT,
    ADD CONSTRAINT clubs_rejection_kind_check CHECK (rejection_kind IN ('REJECTED', 'WITHDRAWN')),
    ADD CONSTRAINT clubs_rejection_reason_check
        CHECK (rejection_reason IS NULL OR char_length(rejection_reason) BETWEEN 10 AND 500),
    ADD CONSTRAINT clubs_rejection_complete_check CHECK (
        (rejected_at IS NULL AND rejection_reason IS NULL AND rejection_kind IS NULL AND rejected_by IS NULL)
        OR (rejected_at IS NOT NULL AND rejection_reason IS NOT NULL AND rejection_kind IS NOT NULL)
    ),
    ADD CONSTRAINT clubs_rejected_not_approved_check CHECK (rejected_at IS NULL OR approved_at IS NULL);

REVOKE SELECT (rejected_at, rejected_by, rejection_reason, rejection_kind) ON public.clubs
    FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.guard_club_approval()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
    IF (SELECT auth.uid()) IS NULL
       OR (SELECT public.get_my_role()) = 'ADMIN' THEN
        RETURN NEW;
    END IF;

    IF TG_OP = 'INSERT' THEN
        NEW.approved_at := NULL;
        NEW.approved_by := NULL;
        NEW.rejected_at := NULL;
        NEW.rejected_by := NULL;
        NEW.rejection_reason := NULL;
        NEW.rejection_kind := NULL;
    ELSIF NEW.approved_at IS DISTINCT FROM OLD.approved_at
       OR NEW.approved_by IS DISTINCT FROM OLD.approved_by
       OR NEW.rejected_at IS DISTINCT FROM OLD.rejected_at
       OR NEW.rejected_by IS DISTINCT FROM OLD.rejected_by
       OR NEW.rejection_reason IS DISTINCT FROM OLD.rejection_reason
       OR NEW.rejection_kind IS DISTINCT FROM OLD.rejection_kind THEN
        RAISE EXCEPTION 'Doar un administrator poate aproba sau respinge un club'
            USING ERRCODE = '42501';
    END IF;
    RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.guard_club_approval() FROM PUBLIC, anon, authenticated;

CREATE FUNCTION private.club_rejection_reason(p_reason TEXT)
RETURNS TEXT
LANGUAGE plpgsql
IMMUTABLE
SET search_path = ''
AS $$
DECLARE
    v_reason TEXT := btrim(regexp_replace(coalesce(p_reason, ''), '\s+', ' ', 'g'));
BEGIN
    IF char_length(v_reason) NOT BETWEEN 10 AND 500 THEN
        RAISE EXCEPTION 'Scrie un motiv între 10 și 500 de caractere.'
            USING ERRCODE = '22023', HINT = 'club_rejection_reason';
    END IF;
    RETURN v_reason;
END;
$$;
REVOKE ALL ON FUNCTION private.club_rejection_reason(TEXT) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.approve_club(p_club_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_changed INTEGER;
BEGIN
    IF (SELECT public.get_my_role()) IS DISTINCT FROM 'ADMIN' THEN
        RAISE EXCEPTION 'Doar administratorii pot aproba cluburi'
            USING ERRCODE = '42501';
    END IF;

    PERFORM set_config('motion.audit_explicit', 'on', true);
    UPDATE public.clubs
       SET approved_at = now(), approved_by = (SELECT auth.uid()),
           rejected_at = NULL, rejected_by = NULL, rejection_reason = NULL, rejection_kind = NULL
     WHERE id = p_club_id AND approved_at IS NULL;
    GET DIAGNOSTICS v_changed = ROW_COUNT;
    PERFORM set_config('motion.audit_explicit', 'off', true);

    IF v_changed > 0 THEN
        PERFORM private.write_admin_audit((SELECT auth.uid()), 'club.approve', 'clubs', p_club_id);
    ELSIF NOT EXISTS (SELECT 1 FROM public.clubs WHERE id = p_club_id) THEN
        RAISE EXCEPTION 'Clubul nu există' USING ERRCODE = 'P0002';
    END IF;
END;
$$;
REVOKE ALL ON FUNCTION public.approve_club(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.approve_club(uuid) TO authenticated;

CREATE FUNCTION public.reject_club(p_club_id uuid, p_reason text)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_reason TEXT;
    v_club public.clubs;
BEGIN
    IF (SELECT public.get_my_role()) IS DISTINCT FROM 'ADMIN' THEN
        RAISE EXCEPTION 'Doar administratorii pot respinge cluburi'
            USING ERRCODE = '42501';
    END IF;
    v_reason := private.club_rejection_reason(p_reason);

    SELECT * INTO v_club FROM public.clubs WHERE id = p_club_id FOR UPDATE;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Clubul nu există' USING ERRCODE = 'P0002';
    END IF;
    IF v_club.approved_at IS NOT NULL THEN
        RAISE EXCEPTION 'Clubul e aprobat. Folosește „Retrage aprobarea”.'
            USING ERRCODE = 'P0001', HINT = 'club_already_approved';
    END IF;

    PERFORM set_config('motion.audit_explicit', 'on', true);
    UPDATE public.clubs
       SET rejected_at = now(), rejected_by = (SELECT auth.uid()), rejection_reason = v_reason,
           rejection_kind = coalesce(v_club.rejection_kind, 'REJECTED')
     WHERE id = p_club_id;
    PERFORM set_config('motion.audit_explicit', 'off', true);

    PERFORM private.write_admin_audit((SELECT auth.uid()), 'club.reject', 'clubs', p_club_id,
        jsonb_build_object('kind', coalesce(v_club.rejection_kind, 'REJECTED')));
END;
$$;
REVOKE ALL ON FUNCTION public.reject_club(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.reject_club(uuid, text) TO authenticated;

CREATE FUNCTION public.unapprove_club(p_club_id uuid, p_reason text)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_reason TEXT;
    v_club public.clubs;
BEGIN
    IF (SELECT public.get_my_role()) IS DISTINCT FROM 'ADMIN' THEN
        RAISE EXCEPTION 'Doar administratorii pot retrage aprobarea unui club'
            USING ERRCODE = '42501';
    END IF;
    v_reason := private.club_rejection_reason(p_reason);

    SELECT * INTO v_club FROM public.clubs WHERE id = p_club_id FOR UPDATE;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Clubul nu există' USING ERRCODE = 'P0002';
    END IF;
    IF v_club.approved_at IS NULL THEN
        RAISE EXCEPTION 'Clubul nu e aprobat.'
            USING ERRCODE = 'P0001', HINT = 'club_not_approved';
    END IF;

    PERFORM set_config('motion.audit_explicit', 'on', true);
    UPDATE public.clubs
       SET approved_at = NULL, approved_by = NULL,
           rejected_at = now(), rejected_by = (SELECT auth.uid()), rejection_reason = v_reason,
           rejection_kind = 'WITHDRAWN'
     WHERE id = p_club_id;
    PERFORM set_config('motion.audit_explicit', 'off', true);

    PERFORM private.write_admin_audit((SELECT auth.uid()), 'club.unapprove', 'clubs', p_club_id);
END;
$$;
REVOKE ALL ON FUNCTION public.unapprove_club(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.unapprove_club(uuid, text) TO authenticated;

DROP FUNCTION IF EXISTS public.admin_clubs();
CREATE FUNCTION public.admin_clubs()
RETURNS TABLE (
    id uuid,
    name text,
    city text,
    email text,
    phone text,
    company_cui text,
    company_name text,
    company_address text,
    company_reg_number text,
    approved_at timestamptz,
    rejected_at timestamptz,
    rejection_kind text,
    rejection_reason text,
    rejected_by_name text
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
    IF (SELECT public.get_my_role()) IS DISTINCT FROM 'ADMIN' THEN
        RAISE EXCEPTION 'Doar administratorii pot citi lista de cluburi'
            USING ERRCODE = '42501';
    END IF;

    RETURN QUERY
        SELECT c.id, c.name, c.city, c.email, c.phone, c.company_cui,
               c.company_name, c.company_address, c.company_reg_number,
               c.approved_at, c.rejected_at, c.rejection_kind, c.rejection_reason, rb.name
        FROM public.clubs c
        LEFT JOIN public.profiles rb ON rb.id = c.rejected_by
        ORDER BY c.name ASC, c.id ASC;
END;
$$;
REVOKE ALL ON FUNCTION public.admin_clubs() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_clubs() TO authenticated;

NOTIFY pgrst, 'reload schema';

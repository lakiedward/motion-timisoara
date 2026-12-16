-- The owner of a rejected club, or of a club whose approval was withdrawn, asks for a new review (owner decision
-- of 2026-12-16, relayed by the project lead: button "Retrimite la verificare" in the rejection banner, #538).
-- Number 00180: 00179 is the highest number on master and no open PR holds a migration.
-- Builds on 00101 (club approval), 00169 (private.caller_owns_club), 00170 (audit log) and 00176 (rejection
-- columns, guard_club_approval).
--
-- public.resubmit_club(club)
--   Caller: the owner of the club (a CLUB account or the coach who owns the club), active (enabled, not
--   soft-deleted). Allowed only while the club is rejected or its approval is withdrawn (rejected_at set,
--   approved_at NULL). It moves the current rejection (kind, reason, when, by whom) to
--   private.club_rejection_history, clears the rejection columns, so the club is pending again and shows up
--   in the admin approval list, and writes an audit_logs row 'club.resubmit' with source 'owner'.
--   A second call before the admin decides again is refused (the club is pending, not rejected), so an
--   owner cannot send several requests in a row.
--   Errors (SQLSTATE / HINT):
--     22023 / invalid_request     no club id
--     PT404 / club_not_found      no such club (PostgREST answers HTTP 404)
--     42501 / club_forbidden      anonymous, inactive account, or not the owner of the club
--     P0001 / club_not_rejected   the club is pending (including already resubmitted) or approved
-- guard_club_approval
--   Same rule as 00176, plus one exception for resubmit_club: the active owner may clear a rejection, and only
--   that (approval columns unchanged, all four rejection columns NULL), when the same transaction already wrote
--   the history row for this rejection (club, rejected_at, resubmitted_at = now(), resubmitted_by = caller).
--   Clients cannot write that table (no grants), so the only way to clear a rejection stays resubmit_club.
-- private.club_rejection_history
--   One row per resubmission with the rejection it replaced. Not readable by clients (RLS on, no grants).
--   Rows go away with the club (ON DELETE CASCADE); rejected_by and resubmitted_by become NULL when the
--   account is deleted.
-- The audit row has source 'owner', so the admin "Jurnal" page (which lists source 'admin') does not show it;
-- the admin sees the club in the pending list again.

CREATE TABLE private.club_rejection_history (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    club_id UUID NOT NULL REFERENCES public.clubs(id) ON DELETE CASCADE,
    rejection_kind TEXT NOT NULL CHECK (rejection_kind IN ('REJECTED', 'WITHDRAWN')),
    rejection_reason TEXT NOT NULL,
    rejected_at TIMESTAMPTZ NOT NULL,
    rejected_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
    resubmitted_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    resubmitted_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL
);
CREATE INDEX club_rejection_history_club_idx ON private.club_rejection_history (club_id, resubmitted_at DESC);
ALTER TABLE private.club_rejection_history ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON private.club_rejection_history FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON private.club_rejection_history TO service_role;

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
        IF OLD.rejected_at IS NOT NULL AND OLD.approved_at IS NULL
           AND NEW.approved_at IS NULL AND NEW.approved_by IS NOT DISTINCT FROM OLD.approved_by
           AND NEW.rejected_at IS NULL AND NEW.rejected_by IS NULL
           AND NEW.rejection_reason IS NULL AND NEW.rejection_kind IS NULL
           AND private.caller_owns_club(OLD.id)
           AND EXISTS (
               SELECT 1 FROM private.club_rejection_history h
                WHERE h.club_id = OLD.id AND h.rejected_at = OLD.rejected_at
                  AND h.resubmitted_at = now() AND h.resubmitted_by = (SELECT auth.uid())
           ) THEN
            RETURN NEW;
        END IF;
        RAISE EXCEPTION 'Doar un administrator poate aproba sau respinge un club'
            USING ERRCODE = '42501';
    END IF;
    RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.guard_club_approval() FROM PUBLIC, anon, authenticated;

CREATE FUNCTION public.resubmit_club(p_club_id UUID)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_user UUID := (SELECT auth.uid());
    v_club public.clubs;
    v_history UUID;
BEGIN
    IF p_club_id IS NULL THEN
        RAISE EXCEPTION 'Cererea nu este validă.' USING ERRCODE = '22023', HINT = 'invalid_request';
    END IF;
    SELECT * INTO v_club FROM public.clubs WHERE id = p_club_id FOR UPDATE;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Clubul nu există.' USING ERRCODE = 'PT404', HINT = 'club_not_found';
    END IF;
    IF v_user IS NULL OR NOT private.caller_owns_club(p_club_id) THEN
        RAISE EXCEPTION 'Doar proprietarul clubului poate cere o nouă verificare.'
            USING ERRCODE = '42501', HINT = 'club_forbidden';
    END IF;
    IF v_club.rejected_at IS NULL OR v_club.approved_at IS NOT NULL THEN
        RAISE EXCEPTION 'Clubul nu este respins, deci nu poate fi retrimis la verificare.'
            USING ERRCODE = 'P0001', HINT = 'club_not_rejected';
    END IF;

    INSERT INTO private.club_rejection_history
        (club_id, rejection_kind, rejection_reason, rejected_at, rejected_by, resubmitted_by)
    VALUES (v_club.id, v_club.rejection_kind, v_club.rejection_reason, v_club.rejected_at, v_club.rejected_by, v_user)
    RETURNING id INTO v_history;

    UPDATE public.clubs
       SET rejected_at = NULL, rejected_by = NULL, rejection_reason = NULL, rejection_kind = NULL
     WHERE id = p_club_id;

    INSERT INTO public.audit_logs (actor_user_id, target_entity_id, target_entity_type, action, metadata)
    VALUES (v_user, p_club_id, 'clubs', 'club.resubmit',
        jsonb_build_object('source', 'owner', 'previous_kind', v_club.rejection_kind,
                           'previous_rejected_at', v_club.rejected_at, 'history_id', v_history));
END;
$$;
REVOKE ALL ON FUNCTION public.resubmit_club(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.resubmit_club(UUID) TO authenticated, service_role;

NOTIFY pgrst, 'reload schema';

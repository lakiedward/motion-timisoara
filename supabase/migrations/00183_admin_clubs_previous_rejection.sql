-- The admin club list shows why a resubmitted club was rejected before.
-- Number 00183: 00181 is held by PR #540 and 00182 by PR #541; this migration is independent of both.
-- Builds on 00176 (admin_clubs with the current rejection) and 00180 (private.club_rejection_history, written by
-- resubmit_club when the owner sends a rejected club back for review). The history is not readable by clients,
-- so after a resubmit the admin saw the club in "De aprobat" with no trace of the earlier decision.
--
-- public.admin_clubs()
--   Same ADMIN check, same rows and order as 00176. Adds the latest history row of each club:
--   previous_rejection_kind, previous_rejection_reason, previous_rejected_at, previous_rejected_by_name (NULL when
--   the admin account is gone) and resubmitted_at, plus resubmit_count (number of resubmits, 0 when none).
--   The columns are filled for every club with history, also after a later approval; the screen shows them only
--   while the club waits for a decision. The return type changes, so the function is dropped and created again
--   with the same grants.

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
    rejected_by_name text,
    previous_rejection_kind text,
    previous_rejection_reason text,
    previous_rejected_at timestamptz,
    previous_rejected_by_name text,
    resubmitted_at timestamptz,
    resubmit_count integer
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
               c.approved_at, c.rejected_at, c.rejection_kind, c.rejection_reason, rb.name,
               h.rejection_kind, h.rejection_reason, h.rejected_at, hb.name, h.resubmitted_at,
               coalesce(h.total, 0)::integer
        FROM public.clubs c
        LEFT JOIN public.profiles rb ON rb.id = c.rejected_by
        LEFT JOIN LATERAL (
            SELECT x.rejection_kind, x.rejection_reason, x.rejected_at, x.rejected_by, x.resubmitted_at,
                   count(*) OVER () AS total
              FROM private.club_rejection_history x
             WHERE x.club_id = c.id
             ORDER BY x.resubmitted_at DESC, x.id DESC
             LIMIT 1
        ) h ON true
        LEFT JOIN public.profiles hb ON hb.id = h.rejected_by
        ORDER BY c.name ASC, c.id ASC;
END;
$$;
REVOKE ALL ON FUNCTION public.admin_clubs() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_clubs() TO authenticated;

NOTIFY pgrst, 'reload schema';

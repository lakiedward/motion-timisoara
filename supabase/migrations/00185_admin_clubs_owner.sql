-- The admin club list can be searched by the club owner (name or email of the account that owns the club).
-- Number 00185: 00183 is the highest number on master and 00184 is held by PR #546 (feedback); independent.
-- Builds on 00183 (admin_clubs with the current and the previous rejection).
--
-- public.admin_clubs()
--   Same ADMIN check, rows, order, grants and columns as 00183, plus the owner of each club, last:
--   owner_user_id, owner_name, owner_email and owner_role (CLUB or COACH; a coach can own a club, 00169).
--   clubs.owner_user_id is NOT NULL with ON DELETE CASCADE, so every club has an owner row; the LEFT JOIN only
--   guards against a profile that is missing for another reason. Only the name and the email are returned,
--   the same fields the admin already reads on the "Utilizatori" page; no phone or address.
--   The return type changes, so the function is dropped and created again with the same grants.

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
    resubmit_count integer,
    owner_user_id uuid,
    owner_name text,
    owner_email text,
    owner_role text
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
               coalesce(h.total, 0)::integer,
               c.owner_user_id, op.name, op.email, op.role::text
        FROM public.clubs c
        LEFT JOIN public.profiles op ON op.id = c.owner_user_id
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

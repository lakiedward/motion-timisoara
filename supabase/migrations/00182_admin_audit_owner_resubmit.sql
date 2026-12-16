-- The admin "Jurnal" page also lists the owner's request for a new review of a rejected club.
-- Number 00182: 00181 is reserved by PR #540. 00180 (PR #539, public.resubmit_club, in master) writes
-- audit_logs rows with action 'club.resubmit' and metadata source 'owner'. This migration does not depend on
-- 00180 being applied: before it, there are simply no such rows. The note in 00180 that the Jurnal does not
-- show owner rows stops being true here for club.resubmit.
--
-- public.admin_audit_log(...)
--   Same arguments, same ADMIN check, same keyset paging and entity filter as 00170. It now also returns
--   owner rows with action 'club.resubmit' (only that action: other non-admin sources, such as the contact
--   form, stay out), and a new last column "source" ('admin' or 'owner') so the screen can mark them
--   "Cerut de proprietar". The return type changes, so the function is dropped and created again with the
--   same grants.
-- audit_logs_owner_resubmit_idx
--   Partial index for the owner rows, next to audit_logs_admin_timestamp_idx (00170), so the OR in the
--   filter can still use indexes.

CREATE INDEX IF NOT EXISTS audit_logs_owner_resubmit_idx
    ON public.audit_logs (timestamp DESC, id DESC)
    WHERE metadata ->> 'source' = 'owner' AND action = 'club.resubmit';

DROP FUNCTION IF EXISTS public.admin_audit_log(TIMESTAMPTZ, UUID, TEXT, INTEGER);

CREATE FUNCTION public.admin_audit_log(
    p_before TIMESTAMPTZ DEFAULT NULL,
    p_before_id UUID DEFAULT NULL,
    p_entity_type TEXT DEFAULT NULL,
    p_limit INTEGER DEFAULT 50
)
RETURNS TABLE (
    id UUID,
    created_at TIMESTAMPTZ,
    actor_user_id UUID,
    actor_name TEXT,
    action TEXT,
    entity_type TEXT,
    entity_id UUID,
    columns TEXT[],
    source TEXT
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
    IF (SELECT public.get_my_role()) IS DISTINCT FROM 'ADMIN' THEN
        RAISE EXCEPTION 'Doar administratorii pot citi jurnalul' USING ERRCODE = '42501';
    END IF;

    RETURN QUERY
        SELECT l.id, l.timestamp, l.actor_user_id, p.name, l.action, l.target_entity_type,
               l.target_entity_id,
               coalesce(ARRAY(SELECT jsonb_array_elements_text(l.metadata -> 'columns')), '{}'),
               l.metadata ->> 'source'
          FROM public.audit_logs l
          LEFT JOIN public.profiles p ON p.id = l.actor_user_id
         WHERE (l.metadata ->> 'source' = 'admin'
                OR (l.metadata ->> 'source' = 'owner' AND l.action = 'club.resubmit'))
           AND (p_before IS NULL
                OR (l.timestamp, l.id) < (p_before, coalesce(p_before_id, 'ffffffff-ffff-ffff-ffff-ffffffffffff'::UUID)))
           AND (p_entity_type IS NULL OR l.target_entity_type = p_entity_type)
         ORDER BY l.timestamp DESC, l.id DESC
         LIMIT least(greatest(coalesce(p_limit, 50), 1), 100);
END;
$$;
REVOKE ALL ON FUNCTION public.admin_audit_log(TIMESTAMPTZ, UUID, TEXT, INTEGER) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_audit_log(TIMESTAMPTZ, UUID, TEXT, INTEGER) TO authenticated;

NOTIFY pgrst, 'reload schema';

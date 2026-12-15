-- Admin audit log foundation (spec 2026-12-15-admin-audit-log.md).
--
-- public.audit_logs existed since 00001 but no admin action wrote to it, and any
-- ADMIN could insert, edit or delete rows. From now on:
--   * the table is append-only for clients: authenticated users can no longer
--     insert, update or delete rows; only SECURITY DEFINER functions and the
--     service role write it (contact-form keeps working);
--   * private.write_admin_audit() is the one writer for admin actions;
--   * approve_club() records "club.approve";
--   * a trigger records every direct write that an active ADMIN makes on the
--     tables the admin panel edits, with the changed column names only (no
--     values, so no personal data is copied into the log);
--   * public.log_admin_action_as() lets service-role Edge functions record an
--     action for the ADMIN who called them (admin-set-user-enabled);
--   * public.admin_audit_log() is the read path for the admin screen.

DROP POLICY IF EXISTS "audit_logs_insert" ON public.audit_logs;
DROP POLICY IF EXISTS "audit_logs_update" ON public.audit_logs;
DROP POLICY IF EXISTS "audit_logs_delete" ON public.audit_logs;
REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON public.audit_logs FROM anon, authenticated;

CREATE INDEX IF NOT EXISTS audit_logs_admin_timestamp_idx
    ON public.audit_logs (timestamp DESC, id DESC)
    WHERE metadata ->> 'source' = 'admin';

CREATE OR REPLACE FUNCTION private.write_admin_audit(
    p_actor UUID,
    p_action TEXT,
    p_entity_type TEXT,
    p_entity_id UUID,
    p_details JSONB DEFAULT '{}'::JSONB
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
    INSERT INTO public.audit_logs (actor_user_id, target_entity_id, target_entity_type, action, metadata)
    VALUES (
        p_actor,
        p_entity_id,
        p_entity_type,
        p_action,
        coalesce(p_details, '{}'::JSONB) || jsonb_build_object('source', 'admin')
    );
END;
$$;
REVOKE ALL ON FUNCTION private.write_admin_audit(UUID, TEXT, TEXT, UUID, JSONB) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION private.audit_admin_write()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_uid UUID := auth.uid();
    v_row JSONB;
    v_entity UUID;
    v_columns TEXT[];
BEGIN
    IF v_uid IS NULL
        OR coalesce(current_setting('motion.audit_explicit', true), '') = 'on'
        OR (SELECT public.get_my_role()) IS DISTINCT FROM 'ADMIN' THEN
        RETURN NULL;
    END IF;

    v_row := CASE WHEN TG_OP = 'DELETE' THEN to_jsonb(OLD) ELSE to_jsonb(NEW) END;
    v_entity := (v_row ->> 'id')::UUID;
    IF v_entity IS NULL THEN
        RETURN NULL;
    END IF;

    IF TG_OP = 'UPDATE' THEN
        SELECT coalesce(array_agg(n.key ORDER BY n.key), '{}')
          INTO v_columns
          FROM jsonb_each(to_jsonb(NEW)) AS n
         WHERE n.key NOT IN ('updated_at')
           AND n.value IS DISTINCT FROM (to_jsonb(OLD) -> n.key);
        IF cardinality(v_columns) = 0 THEN
            RETURN NULL;
        END IF;
    END IF;

    PERFORM private.write_admin_audit(
        v_uid,
        TG_TABLE_NAME || '.' || lower(TG_OP),
        TG_TABLE_NAME,
        v_entity,
        CASE WHEN TG_OP = 'UPDATE' THEN jsonb_build_object('columns', to_jsonb(v_columns)) ELSE '{}'::JSONB END
    );
    RETURN NULL;
END;
$$;
REVOKE ALL ON FUNCTION private.audit_admin_write() FROM PUBLIC, anon, authenticated;

DO $$
DECLARE
    v_table TEXT;
BEGIN
    FOREACH v_table IN ARRAY ARRAY[
        'profiles', 'coach_profiles', 'clubs', 'coach_invitation_codes', 'club_invitation_codes',
        'courses', 'activities', 'camps', 'competitions', 'locations', 'sports'
    ] LOOP
        EXECUTE format('DROP TRIGGER IF EXISTS audit_admin_write ON public.%I', v_table);
        EXECUTE format(
            'CREATE TRIGGER audit_admin_write AFTER INSERT OR UPDATE OR DELETE ON public.%I '
            'FOR EACH ROW EXECUTE FUNCTION private.audit_admin_write()',
            v_table
        );
    END LOOP;
END;
$$;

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
       SET approved_at = now(), approved_by = (SELECT auth.uid())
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

CREATE OR REPLACE FUNCTION public.log_admin_action_as(
    p_actor UUID,
    p_action TEXT,
    p_entity_type TEXT,
    p_entity_id UUID
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM public.profiles
         WHERE id = p_actor AND role = 'ADMIN' AND enabled AND deleted_at IS NULL
    ) THEN
        RAISE EXCEPTION 'Doar administratorii apar în jurnal' USING ERRCODE = '42501';
    END IF;
    IF p_action !~ '^[a-z_]+\.[a-z_]+$' OR p_entity_type !~ '^[a-z_]+$' OR p_entity_id IS NULL THEN
        RAISE EXCEPTION 'Acțiune de jurnal invalidă' USING ERRCODE = '22023';
    END IF;
    PERFORM private.write_admin_audit(p_actor, p_action, p_entity_type, p_entity_id);
END;
$$;
REVOKE ALL ON FUNCTION public.log_admin_action_as(UUID, TEXT, TEXT, UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.log_admin_action_as(UUID, TEXT, TEXT, UUID) TO service_role;

CREATE OR REPLACE FUNCTION public.admin_audit_log(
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
    columns TEXT[]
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
               coalesce(ARRAY(SELECT jsonb_array_elements_text(l.metadata -> 'columns')), '{}')
          FROM public.audit_logs l
          LEFT JOIN public.profiles p ON p.id = l.actor_user_id
         WHERE l.metadata ->> 'source' = 'admin'
           AND (p_before IS NULL
                OR (l.timestamp, l.id) < (p_before, coalesce(p_before_id, 'ffffffff-ffff-ffff-ffff-ffffffffffff'::UUID)))
           AND (p_entity_type IS NULL OR l.target_entity_type = p_entity_type)
         ORDER BY l.timestamp DESC, l.id DESC
         LIMIT least(greatest(coalesce(p_limit, 50), 1), 100);
END;
$$;
REVOKE ALL ON FUNCTION public.admin_audit_log(TIMESTAMPTZ, UUID, TEXT, INTEGER) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_audit_log(TIMESTAMPTZ, UUID, TEXT, INTEGER) TO authenticated;

-- Atomic "delete only if unused" for a location (MCP tool delete_location,
-- spec docs/superpowers/specs/2026-12-09-mcp-server-antrenori-cluburi.md).
--
-- camps.location_id and competitions.location_id are ON DELETE SET NULL, so a
-- plain DELETE silently strips the address from a camp or competition. Courses
-- and activities already block the delete through their foreign keys.
--
-- The function locks the location row FOR UPDATE before it checks for camps
-- and competitions. A concurrent save that points a camp or competition at the
-- location takes a KEY SHARE lock on the same row for its foreign key, so the
-- two serialize: either the save commits first and the check (a new statement
-- under READ COMMITTED) sees it, or the delete commits first and the save fails
-- its foreign key check. No reference is lost in between.
--
-- SECURITY INVOKER: the caller's RLS decides which location it may lock and
-- delete, and the shared-location guard trigger still blocks deleting a
-- location that another organizer uses. Returns the deleted id, or NULL when
-- the location does not exist or is not the caller's to change. A location in
-- use raises SQLSTATE 23503 with HINT 'location_in_use'.

CREATE OR REPLACE FUNCTION public.delete_unused_location(p_location_id UUID)
RETURNS UUID
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
DECLARE
    v_id UUID;
BEGIN
    PERFORM 1 FROM public.locations WHERE id = p_location_id FOR UPDATE;
    IF NOT FOUND THEN
        RETURN NULL;
    END IF;

    IF EXISTS (SELECT 1 FROM public.camps WHERE location_id = p_location_id)
        OR EXISTS (SELECT 1 FROM public.competitions WHERE location_id = p_location_id)
    THEN
        RAISE EXCEPTION USING
            ERRCODE = '23503',
            MESSAGE = 'Locația este folosită de cursuri, activități, tabere sau competiții. O poți dezactiva.',
            HINT = 'location_in_use';
    END IF;

    DELETE FROM public.locations WHERE id = p_location_id RETURNING id INTO v_id;
    RETURN v_id;
END;
$$;

REVOKE ALL ON FUNCTION public.delete_unused_location(UUID) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.delete_unused_location(UUID) FROM anon;
GRANT EXECUTE ON FUNCTION public.delete_unused_location(UUID) TO authenticated;

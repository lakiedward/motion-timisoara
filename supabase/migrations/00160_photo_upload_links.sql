-- Photos through MCP, first delivery
-- (spec docs/superpowers/specs/2026-12-10-mcp-poze.md).
--
-- 1. activity_photos accepts .jpg, .png and .webp gallery files. The MCP
--    tools store a photo from an https address as it is (JPEG, PNG or WebP,
--    checked from its bytes); the site keeps writing .jpg.
-- 2. A gallery (course, camp, activity) holds at most 12 photos, checked in
--    the database. Until now only the browser checked it. The trigger locks
--    the parent row, so two parallel inserts cannot both pass the count.
--    Galleries that already have more photos keep them; only new ones are
--    refused.
-- 3. photo_upload_links: a short-lived link for one exact photo place
--    (create_photo_upload_link tool, page /incarca-poze/:linkId). The link
--    is not a credential: only its owner can read it, and the upload itself
--    goes through the existing Storage and table policies with the user's
--    own session. The columns kind, storage_path and content_type are for a
--    later delivery (the assistant uploads through a signed URL); this
--    delivery creates only 'page' links.

ALTER TABLE public.activity_photos
    DROP CONSTRAINT activity_photos_storage_path_ck;

ALTER TABLE public.activity_photos
    ADD CONSTRAINT activity_photos_storage_path_ck CHECK (
        storage_path ~ ('^' || activity_id::text || '/gallery/[0-9a-f-]{36}\.(jpg|png|webp)$')
    );

CREATE FUNCTION public.guard_gallery_photo_limit()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_count INTEGER;
BEGIN
    IF TG_TABLE_NAME = 'course_photos' THEN
        IF TG_OP = 'UPDATE' AND NEW.course_id IS NOT DISTINCT FROM OLD.course_id THEN
            RETURN NEW;
        END IF;
        PERFORM 1 FROM public.courses WHERE id = NEW.course_id FOR NO KEY UPDATE;
        SELECT count(*) INTO v_count FROM public.course_photos WHERE course_id = NEW.course_id;
    ELSIF TG_TABLE_NAME = 'camp_photos' THEN
        IF TG_OP = 'UPDATE' AND NEW.camp_id IS NOT DISTINCT FROM OLD.camp_id THEN
            RETURN NEW;
        END IF;
        PERFORM 1 FROM public.camps WHERE id = NEW.camp_id FOR NO KEY UPDATE;
        SELECT count(*) INTO v_count FROM public.camp_photos WHERE camp_id = NEW.camp_id;
    ELSE
        IF TG_OP = 'UPDATE' AND NEW.activity_id IS NOT DISTINCT FROM OLD.activity_id THEN
            RETURN NEW;
        END IF;
        PERFORM 1 FROM public.activities WHERE id = NEW.activity_id FOR NO KEY UPDATE;
        SELECT count(*) INTO v_count FROM public.activity_photos WHERE activity_id = NEW.activity_id;
    END IF;

    IF v_count >= 12 THEN
        RAISE EXCEPTION 'Galeria are deja 12 poze, cât e maximul. Șterge una ca să adaugi alta.'
            USING ERRCODE = '23514', HINT = 'gallery_full';
    END IF;

    RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.guard_gallery_photo_limit() FROM PUBLIC, anon, authenticated;

CREATE TRIGGER course_photos_limit
    BEFORE INSERT OR UPDATE OF course_id ON public.course_photos
    FOR EACH ROW EXECUTE FUNCTION public.guard_gallery_photo_limit();

CREATE TRIGGER camp_photos_limit
    BEFORE INSERT OR UPDATE OF camp_id ON public.camp_photos
    FOR EACH ROW EXECUTE FUNCTION public.guard_gallery_photo_limit();

CREATE TRIGGER activity_photos_limit
    BEFORE INSERT OR UPDATE OF activity_id ON public.activity_photos
    FOR EACH ROW EXECUTE FUNCTION public.guard_gallery_photo_limit();

CREATE FUNCTION public.can_manage_photo_place(p_place TEXT, p_target_id UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = ''
AS $$
    SELECT CASE
        WHEN p_place IN ('course_hero', 'course_gallery') THEN public.pot_administra_curs(p_target_id)
        WHEN p_place IN ('activity_hero', 'activity_gallery') THEN public.pot_administra_activitate(p_target_id)
        WHEN p_place IN ('camp_hero', 'camp_gallery') THEN public.pot_administra_tabara(p_target_id)
        WHEN p_place IN ('club_logo', 'club_hero') THEN p_target_id IN (SELECT public.my_club_ids())
        WHEN p_place = 'profile_photo' THEN
            p_target_id = (SELECT auth.uid()) AND (SELECT public.get_my_role()) = 'COACH'
        ELSE FALSE
    END
$$;

REVOKE ALL ON FUNCTION public.can_manage_photo_place(TEXT, UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.can_manage_photo_place(TEXT, UUID) TO authenticated;

CREATE TABLE public.photo_upload_links (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL DEFAULT auth.uid() REFERENCES public.profiles(id) ON DELETE CASCADE,
    place TEXT NOT NULL,
    target_id UUID NOT NULL,
    kind TEXT NOT NULL DEFAULT 'page',
    client_id TEXT,
    storage_path TEXT,
    content_type TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    expires_at TIMESTAMPTZ NOT NULL DEFAULT now() + INTERVAL '30 minutes',
    used_at TIMESTAMPTZ,
    CONSTRAINT photo_upload_links_place_ck CHECK (place IN (
        'course_hero', 'course_gallery', 'activity_hero', 'activity_gallery',
        'camp_hero', 'camp_gallery', 'club_logo', 'club_hero', 'profile_photo'
    )),
    CONSTRAINT photo_upload_links_kind_ck CHECK (kind IN ('page', 'direct')),
    CONSTRAINT photo_upload_links_client_ck CHECK (client_id IS NULL OR char_length(client_id) <= 200),
    CONSTRAINT photo_upload_links_type_ck CHECK (
        content_type IS NULL OR content_type IN ('image/jpeg', 'image/png', 'image/webp')
    )
);

CREATE INDEX photo_upload_links_user_idx ON public.photo_upload_links (user_id, expires_at);

ALTER TABLE public.photo_upload_links ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.photo_upload_links FROM PUBLIC, anon, authenticated;
GRANT SELECT, DELETE ON public.photo_upload_links TO authenticated;
GRANT INSERT (place, target_id, client_id) ON public.photo_upload_links TO authenticated;
GRANT UPDATE (used_at) ON public.photo_upload_links TO authenticated;

CREATE POLICY photo_upload_links_select ON public.photo_upload_links
    FOR SELECT TO authenticated
    USING (user_id = (SELECT auth.uid()));

CREATE POLICY photo_upload_links_insert ON public.photo_upload_links
    FOR INSERT TO authenticated
    WITH CHECK (
        user_id = (SELECT auth.uid())
        AND public.can_manage_photo_place(place, target_id)
    );

CREATE POLICY photo_upload_links_use ON public.photo_upload_links
    FOR UPDATE TO authenticated
    USING (user_id = (SELECT auth.uid()) AND used_at IS NULL AND expires_at > now())
    WITH CHECK (user_id = (SELECT auth.uid()) AND used_at IS NOT NULL);

CREATE POLICY photo_upload_links_delete ON public.photo_upload_links
    FOR DELETE TO authenticated
    USING (user_id = (SELECT auth.uid()));

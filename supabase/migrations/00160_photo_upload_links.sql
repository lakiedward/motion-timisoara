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
    -- Set by the database from the caller's token (an MCP OAuth token carries
    -- client_id; a site session does not), never by the caller.
    client_id TEXT DEFAULT left(auth.jwt() ->> 'client_id', 200),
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
GRANT INSERT (place, target_id) ON public.photo_upload_links TO authenticated;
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

-- 4. Gallery reorder in one transaction: the whole gallery is renumbered
--    0..n-1 or nothing changes. SECURITY INVOKER: the table policies decide,
--    the function only keeps the order consistent.
CREATE FUNCTION public.move_gallery_photo(p_kind TEXT, p_photo_id UUID, p_position INTEGER)
RETURNS UUID
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
DECLARE
    v_table TEXT := CASE p_kind WHEN 'course' THEN 'course_photos' WHEN 'activity' THEN 'activity_photos'
                                WHEN 'camp' THEN 'camp_photos' END;
    v_parent_col TEXT := CASE p_kind WHEN 'course' THEN 'course_id' WHEN 'activity' THEN 'activity_id'
                                     WHEN 'camp' THEN 'camp_id' END;
    v_parent UUID;
    v_ids UUID[];
    v_at INTEGER;
    v_count INTEGER;
BEGIN
    IF v_table IS NULL THEN
        RAISE EXCEPTION 'Tipul de galerie nu este cunoscut.' USING ERRCODE = '22023', HINT = 'invalid';
    END IF;

    EXECUTE format('SELECT %I FROM public.%I WHERE id = $1', v_parent_col, v_table)
        INTO v_parent USING p_photo_id;
    IF v_parent IS NULL OR NOT public.can_manage_photo_place(p_kind || '_gallery', v_parent) THEN
        RAISE EXCEPTION 'Nu am găsit poza sau nu ai acces la ea.' USING ERRCODE = '42501', HINT = 'not_found';
    END IF;

    EXECUTE format(
        'SELECT array_agg(id ORDER BY display_order, id) FROM '
        '(SELECT id, display_order FROM public.%I WHERE %I = $1 FOR UPDATE) s',
        v_table, v_parent_col
    ) INTO v_ids USING v_parent;
    IF v_ids IS NULL OR NOT (p_photo_id = ANY (v_ids)) THEN
        RAISE EXCEPTION 'Nu am găsit poza sau nu ai acces la ea.' USING ERRCODE = '42501', HINT = 'not_found';
    END IF;

    v_ids := array_remove(v_ids, p_photo_id);
    v_at := least(greatest(coalesce(p_position, 1), 1), coalesce(array_length(v_ids, 1), 0) + 1);
    v_ids := v_ids[1:v_at - 1] || p_photo_id || v_ids[v_at:];

    EXECUTE format(
        'UPDATE public.%I t SET display_order = o.ord - 1 '
        'FROM unnest($1::uuid[]) WITH ORDINALITY AS o(id, ord) WHERE t.id = o.id',
        v_table
    ) USING v_ids;
    GET DIAGNOSTICS v_count = ROW_COUNT;
    IF v_count <> array_length(v_ids, 1) THEN
        RAISE EXCEPTION 'Nu am putut schimba ordinea pozelor.' USING ERRCODE = '42501', HINT = 'not_found';
    END IF;
    RETURN v_parent;
END;
$$;

REVOKE ALL ON FUNCTION public.move_gallery_photo(TEXT, UUID, INTEGER) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.move_gallery_photo(TEXT, UUID, INTEGER) TO authenticated;

-- 5. Adding one gallery photo. The position is computed after a lock on
--    that gallery (transaction advisory lock, so no UPDATE right on the
--    offer is needed), so two parallel adds get different positions. Used
--    by the MCP tool add_gallery_photo_from_url and by save_photo_upload.
--    SECURITY INVOKER: the gallery table policies decide; the function
--    checks the path, that the file exists, consent and the 12-photo cap
--    (trigger above).
CREATE FUNCTION public.add_gallery_photo(
    p_kind TEXT,
    p_offer_id UUID,
    p_storage_path TEXT,
    p_caption TEXT DEFAULT NULL,
    p_consent BOOLEAN DEFAULT FALSE
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
DECLARE
    v_table TEXT := CASE p_kind WHEN 'course' THEN 'course_photos' WHEN 'activity' THEN 'activity_photos'
                                WHEN 'camp' THEN 'camp_photos' END;
    v_parent_col TEXT := p_kind || '_id';
    v_bucket TEXT := p_kind || '-photos';
    v_caption TEXT := nullif(btrim(p_caption), '');
    v_photo UUID;
    v_position INTEGER;
BEGIN
    IF v_table IS NULL THEN
        RAISE EXCEPTION 'Tipul de galerie nu este cunoscut.' USING ERRCODE = '22023', HINT = 'invalid';
    END IF;
    IF NOT coalesce(p_consent, FALSE) THEN
        RAISE EXCEPTION 'Confirmă că părinții copiilor din poze și-au dat acordul.'
            USING ERRCODE = 'P0001', HINT = 'consent_required';
    END IF;
    IF NOT public.can_manage_photo_place(p_kind || '_gallery', p_offer_id) THEN
        RAISE EXCEPTION 'Nu am găsit oferta sau nu ai acces la ea.' USING ERRCODE = '42501', HINT = 'not_found';
    END IF;
    IF p_storage_path IS NULL OR p_storage_path !~ (
        '^' || p_offer_id::text
        || '/gallery/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(jpg|png|webp)$'
    ) THEN
        RAISE EXCEPTION 'Calea pozei nu se potrivește cu galeria.' USING ERRCODE = '22023', HINT = 'bad_path';
    END IF;
    IF NOT EXISTS (SELECT 1 FROM storage.objects WHERE bucket_id = v_bucket AND name = p_storage_path) THEN
        RAISE EXCEPTION 'Poza nu a ajuns în stocare. Încearcă din nou.' USING ERRCODE = 'P0001', HINT = 'upload_missing';
    END IF;
    IF char_length(v_caption) > 60 THEN
        RAISE EXCEPTION 'Descrierea are cel mult 60 de caractere.' USING ERRCODE = '22023', HINT = 'invalid';
    END IF;

    PERFORM pg_advisory_xact_lock(hashtextextended(v_table || ':' || p_offer_id::text, 0));

    IF v_table = 'course_photos' THEN
        INSERT INTO public.course_photos
            (course_id, storage_path, display_order, caption, consent_confirmed_at, content_type)
        SELECT p_offer_id, p_storage_path, coalesce(max(display_order) + 1, 0), v_caption, now(),
               CASE substring(p_storage_path FROM '\.([a-z]+)$')
                   WHEN 'png' THEN 'image/png' WHEN 'webp' THEN 'image/webp' ELSE 'image/jpeg' END
        FROM public.course_photos WHERE course_id = p_offer_id
        RETURNING id INTO v_photo;
    ELSE
        EXECUTE format(
            'INSERT INTO public.%I (%I, storage_path, display_order, caption, consent_confirmed_at) '
            'SELECT $1, $2, coalesce(max(display_order) + 1, 0), $3, now() FROM public.%I WHERE %I = $1 '
            'RETURNING id',
            v_table, v_parent_col, v_table, v_parent_col
        ) INTO v_photo USING p_offer_id, p_storage_path, v_caption;
    END IF;

    EXECUTE format('SELECT count(*) FROM public.%I WHERE %I = $1', v_table, v_parent_col)
        INTO v_position USING p_offer_id;
    RETURN jsonb_build_object('photoId', v_photo, 'position', v_position);
END;
$$;

REVOKE ALL ON FUNCTION public.add_gallery_photo(TEXT, UUID, TEXT, TEXT, BOOLEAN) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.add_gallery_photo(TEXT, UUID, TEXT, TEXT, BOOLEAN) TO authenticated;

-- 6. Saving a photo through an upload link, in one transaction with the link
--    check: the photo is saved only while the link is the caller's, unused
--    and not expired, and for a single place (hero, logo, profile) the link
--    is consumed in the same transaction. The file is uploaded first by the
--    page with the normal Storage policies; this function checks that the
--    path belongs to the link's place and that the file exists, then writes
--    the column or gallery row with the caller's own table policies
--    (SECURITY INVOKER). It returns the replaced path, which the page then
--    removes from Storage. A gallery keeps the link open (p_finish false)
--    until the user taps "Gata"; that last step is the used_at update.
CREATE FUNCTION public.save_photo_upload(
    p_link_id UUID,
    p_storage_path TEXT,
    p_consent BOOLEAN DEFAULT FALSE,
    p_finish BOOLEAN DEFAULT TRUE
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
DECLARE
    v_uid UUID := (SELECT auth.uid());
    v_link public.photo_upload_links;
    v_gallery BOOLEAN;
    v_finish BOOLEAN;
    v_bucket TEXT;
    v_folder TEXT;
    v_table TEXT;
    v_column TEXT;
    v_old TEXT;
    v_photo UUID;
    v_count INTEGER;
BEGIN
    SELECT * INTO v_link FROM public.photo_upload_links WHERE id = p_link_id AND user_id = v_uid;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Linkul nu există sau e pentru alt cont.' USING ERRCODE = '42501', HINT = 'link_not_found';
    END IF;
    IF v_link.used_at IS NOT NULL THEN
        RAISE EXCEPTION 'Linkul a fost deja folosit.' USING ERRCODE = 'P0001', HINT = 'link_used';
    END IF;
    IF v_link.expires_at <= now() THEN
        RAISE EXCEPTION 'Linkul a expirat. Cere asistentului unul nou.' USING ERRCODE = 'P0001', HINT = 'link_expired';
    END IF;
    -- The update policy (own, unused, not expired) is checked again under the lock.
    PERFORM 1 FROM public.photo_upload_links WHERE id = p_link_id FOR UPDATE;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Linkul a fost deja folosit.' USING ERRCODE = 'P0001', HINT = 'link_used';
    END IF;

    v_gallery := v_link.place LIKE '%\_gallery';
    v_finish := coalesce(p_finish, TRUE) OR NOT v_gallery;
    v_bucket := CASE split_part(v_link.place, '_', 1)
        WHEN 'course' THEN 'course-photos' WHEN 'activity' THEN 'activity-photos'
        WHEN 'camp' THEN 'camp-photos' WHEN 'club' THEN 'club-assets' ELSE 'coach-photos' END;
    v_folder := CASE
        WHEN v_gallery THEN '/gallery'
        WHEN v_link.place = 'club_logo' THEN '/logo'
        WHEN v_link.place = 'profile_photo' THEN ''
        ELSE '/hero' END;
    IF p_storage_path IS NULL OR p_storage_path !~ (
        '^' || v_link.target_id::text || v_folder
        || '/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(jpg|png|webp)$'
    ) THEN
        RAISE EXCEPTION 'Calea pozei nu se potrivește cu linkul.' USING ERRCODE = '22023', HINT = 'bad_path';
    END IF;
    IF NOT EXISTS (SELECT 1 FROM storage.objects WHERE bucket_id = v_bucket AND name = p_storage_path) THEN
        RAISE EXCEPTION 'Poza nu a ajuns în stocare. Încearcă din nou.' USING ERRCODE = 'P0001', HINT = 'upload_missing';
    END IF;

    IF v_gallery THEN
        v_photo := (public.add_gallery_photo(
            split_part(v_link.place, '_', 1), v_link.target_id, p_storage_path, NULL, p_consent
        ) ->> 'photoId')::UUID;
    ELSIF v_link.place = 'profile_photo' THEN
        UPDATE public.coach_profiles n SET photo_storage_path = p_storage_path
        FROM (SELECT id, photo_storage_path AS old FROM public.coach_profiles WHERE user_id = v_uid FOR UPDATE) o
        WHERE n.id = o.id
        RETURNING o.old INTO v_old;
        GET DIAGNOSTICS v_count = ROW_COUNT;
        IF v_count = 0 THEN
            INSERT INTO public.coach_profiles (user_id, photo_storage_path) VALUES (v_uid, p_storage_path);
        END IF;
    ELSE
        v_table := CASE split_part(v_link.place, '_', 1)
            WHEN 'course' THEN 'courses' WHEN 'activity' THEN 'activities'
            WHEN 'camp' THEN 'camps' ELSE 'clubs' END;
        v_column := CASE WHEN v_link.place = 'club_logo' THEN 'logo_storage_path' ELSE 'hero_photo_storage_path' END;
        EXECUTE format(
            'UPDATE public.%I n SET %I = $2 '
            'FROM (SELECT id, %I AS old FROM public.%I WHERE id = $1 FOR UPDATE) o '
            'WHERE n.id = o.id RETURNING o.old',
            v_table, v_column, v_column, v_table
        ) INTO v_old USING v_link.target_id, p_storage_path;
        GET DIAGNOSTICS v_count = ROW_COUNT;
        IF v_count = 0 THEN
            RAISE EXCEPTION 'Nu am găsit locul pozei sau nu ai acces la el.' USING ERRCODE = '42501', HINT = 'target_missing';
        END IF;
    END IF;

    IF v_finish THEN
        UPDATE public.photo_upload_links SET used_at = now() WHERE id = p_link_id;
    END IF;

    RETURN jsonb_build_object(
        'photoId', v_photo,
        'oldPath', nullif(v_old, p_storage_path),
        'used', v_finish
    );
END;
$$;

REVOKE ALL ON FUNCTION public.save_photo_upload(UUID, TEXT, BOOLEAN, BOOLEAN) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.save_photo_upload(UUID, TEXT, BOOLEAN, BOOLEAN) TO authenticated;

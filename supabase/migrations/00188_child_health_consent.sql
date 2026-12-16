-- 00188 — Separate, provable consent for a child's health data (GDPR art. 7 and art. 9(2)(a)).
--
-- Number 00188: 00186 is the highest number on master and 00187 is taken by PR #556.
--
-- Spec: Livia Legal Motion, 2026-12-16 "acord separat pentru datele de sănătate ale copilului", variant A for
-- existing data, approved by the owner on 2026-12-16.
--
-- 1. children.health_consent_at / health_consent_version. Without consent the three health fields
--    (allergies, medical_notes, dietary_restrictions) must be NULL, so organizers have nothing to read and
--    children_select needs no column filter. swim_level stays outside the consent.
-- 2. Only the server writes the consent columns: authenticated clients get 42501/health_consent_server_only.
-- 3. public.set_child_health_consent(child, given, version): parent of the child only; only the current
--    checkbox text version (1.0) is accepted, so the proof never cites a text that does not exist; now() from the
--    database; GIVEN restores pending data (variant A); WITHDRAWN empties the fields in the same transaction.
-- 4. public.child_consent_events: append-only proof (no health content); clients can only read their own.
-- 5. Variant A: existing values move to public.child_health_pending (parent and admin only) and the fields in
--    children are emptied; rows without an answer are deleted after 30 days by a daily pg_cron job.
-- 6. delete_my_account() also clears the consent, its events and pending data. Feedback rounds and answers
--    were already erased (CASCADE on hard deletion, trigger profiles_erase_feedback on soft deletion).

-- Consent columns -------------------------------------------------------------------------------------------

ALTER TABLE public.children
    ADD COLUMN health_consent_at TIMESTAMPTZ,
    ADD COLUMN health_consent_version TEXT,
    ADD CONSTRAINT children_health_consent_version_ck
        CHECK (health_consent_version IS NULL OR health_consent_version ~ '^[0-9]{1,3}\.[0-9]{1,3}$'),
    ADD CONSTRAINT children_health_consent_pair_ck
        CHECK ((health_consent_at IS NULL) = (health_consent_version IS NULL));

-- Pending data (variant A) ----------------------------------------------------------------------------------

CREATE TABLE public.child_health_pending (
    child_id UUID PRIMARY KEY REFERENCES public.children(id) ON DELETE CASCADE,
    parent_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
    allergies TEXT,
    medical_notes TEXT,
    dietary_restrictions TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    delete_after TIMESTAMPTZ NOT NULL DEFAULT now() + INTERVAL '30 days'
);
CREATE INDEX child_health_pending_parent_idx ON public.child_health_pending (parent_id);
CREATE INDEX child_health_pending_delete_after_idx ON public.child_health_pending (delete_after);

ALTER TABLE public.child_health_pending ENABLE ROW LEVEL SECURITY;
CREATE POLICY child_health_pending_select ON public.child_health_pending
    FOR SELECT TO authenticated
    USING (parent_id = (SELECT auth.uid()) OR (SELECT public.get_my_role()) = 'ADMIN');
REVOKE ALL ON public.child_health_pending FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.child_health_pending TO authenticated;

INSERT INTO public.child_health_pending (child_id, parent_id, allergies, medical_notes, dietary_restrictions)
SELECT id, parent_id,
       nullif(btrim(allergies), ''), nullif(btrim(medical_notes), ''), nullif(btrim(dietary_restrictions), '')
FROM public.children
WHERE coalesce(nullif(btrim(allergies), ''), nullif(btrim(medical_notes), ''),
               nullif(btrim(dietary_restrictions), '')) IS NOT NULL;

UPDATE public.children
SET allergies = NULL, medical_notes = NULL, dietary_restrictions = NULL
WHERE allergies IS NOT NULL OR medical_notes IS NOT NULL OR dietary_restrictions IS NOT NULL;

ALTER TABLE public.children
    ADD CONSTRAINT children_health_requires_consent
        CHECK (health_consent_at IS NOT NULL
            OR (allergies IS NULL AND medical_notes IS NULL AND dietary_restrictions IS NULL));

-- Proof of consent -------------------------------------------------------------------------------------------

CREATE TABLE public.child_consent_events (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    child_id UUID NOT NULL REFERENCES public.children(id) ON DELETE CASCADE,
    parent_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
    kind TEXT NOT NULL CHECK (kind IN ('HEALTH', 'PHOTO')),
    action TEXT NOT NULL CHECK (action IN ('GIVEN', 'WITHDRAWN')),
    text_version TEXT NOT NULL CHECK (text_version ~ '^[0-9]{1,3}\.[0-9]{1,3}$'),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX child_consent_events_child_idx ON public.child_consent_events (child_id, created_at);
CREATE INDEX child_consent_events_parent_idx ON public.child_consent_events (parent_id);

ALTER TABLE public.child_consent_events ENABLE ROW LEVEL SECURITY;
CREATE POLICY child_consent_events_select ON public.child_consent_events
    FOR SELECT TO authenticated
    USING (parent_id = (SELECT auth.uid()) OR (SELECT public.get_my_role()) = 'ADMIN');
REVOKE ALL ON public.child_consent_events FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.child_consent_events TO authenticated;

-- Server-only consent columns --------------------------------------------------------------------------------

CREATE FUNCTION private.child_health_consent_server_only()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
    IF current_user IN ('authenticated', 'anon') AND (
        (TG_OP = 'INSERT' AND (NEW.health_consent_at IS NOT NULL OR NEW.health_consent_version IS NOT NULL))
        OR (TG_OP = 'UPDATE' AND (NEW.health_consent_at IS DISTINCT FROM OLD.health_consent_at
            OR NEW.health_consent_version IS DISTINCT FROM OLD.health_consent_version))
    ) THEN
        RAISE EXCEPTION 'Acordul pentru datele de sănătate se dă doar din aplicație'
            USING ERRCODE = '42501', HINT = 'health_consent_server_only';
    END IF;
    RETURN NEW;
END;
$$;
CREATE TRIGGER children_health_consent_server_only
    BEFORE INSERT OR UPDATE OF health_consent_at, health_consent_version ON public.children
    FOR EACH ROW
    EXECUTE FUNCTION private.child_health_consent_server_only();

-- Consent RPC ------------------------------------------------------------------------------------------------

CREATE FUNCTION public.set_child_health_consent(p_child_id UUID, p_given BOOLEAN, p_version TEXT)
RETURNS TIMESTAMPTZ
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_user UUID := auth.uid();
    v_child public.children%ROWTYPE;
    v_pending public.child_health_pending%ROWTYPE;
    v_at TIMESTAMPTZ;
BEGIN
    IF v_user IS NULL OR NOT EXISTS (
        SELECT 1 FROM public.profiles
        WHERE id = v_user AND role = 'PARENT' AND enabled AND deleted_at IS NULL
    ) THEN
        RAISE EXCEPTION 'Doar părintele copilului poate da acordul'
            USING ERRCODE = '42501', HINT = 'health_consent_parent_only';
    END IF;
    IF p_child_id IS NULL OR p_given IS NULL OR p_version IS DISTINCT FROM '1.0' THEN
        RAISE EXCEPTION 'Cerere invalidă' USING ERRCODE = '22023', HINT = 'invalid_request';
    END IF;

    SELECT * INTO v_child FROM public.children
    WHERE id = p_child_id AND parent_id = v_user
    FOR UPDATE;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Copilul nu există' USING ERRCODE = 'P0002', HINT = 'child_not_found';
    END IF;
    SELECT * INTO v_pending FROM public.child_health_pending WHERE child_id = p_child_id FOR UPDATE;

    IF p_given THEN
        v_at := v_child.health_consent_at;
        IF v_at IS NULL OR v_child.health_consent_version IS DISTINCT FROM p_version THEN
            v_at := now();
            UPDATE public.children
            SET health_consent_at = v_at, health_consent_version = p_version
            WHERE id = p_child_id;
            INSERT INTO public.child_consent_events (child_id, parent_id, kind, action, text_version)
            VALUES (p_child_id, v_user, 'HEALTH', 'GIVEN', p_version);
        END IF;
        IF v_pending.child_id IS NOT NULL THEN
            UPDATE public.children
            SET allergies = coalesce(allergies, v_pending.allergies),
                medical_notes = coalesce(medical_notes, v_pending.medical_notes),
                dietary_restrictions = coalesce(dietary_restrictions, v_pending.dietary_restrictions)
            WHERE id = p_child_id;
            DELETE FROM public.child_health_pending WHERE child_id = p_child_id;
        END IF;
        RETURN v_at;
    END IF;

    UPDATE public.children
    SET allergies = NULL, medical_notes = NULL, dietary_restrictions = NULL,
        health_consent_at = NULL, health_consent_version = NULL
    WHERE id = p_child_id;
    DELETE FROM public.child_health_pending WHERE child_id = p_child_id;
    IF v_child.health_consent_at IS NOT NULL THEN
        INSERT INTO public.child_consent_events (child_id, parent_id, kind, action, text_version)
        VALUES (p_child_id, v_user, 'HEALTH', 'WITHDRAWN', v_child.health_consent_version);
    END IF;
    RETURN NULL;
END;
$$;
REVOKE ALL ON FUNCTION public.set_child_health_consent(UUID, BOOLEAN, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.set_child_health_consent(UUID, BOOLEAN, TEXT) TO authenticated;

-- Daily purge of unanswered pending data ---------------------------------------------------------------------

CREATE FUNCTION private.purge_expired_child_health_pending()
RETURNS INTEGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_deleted INTEGER;
BEGIN
    DELETE FROM public.child_health_pending WHERE delete_after <= now();
    GET DIAGNOSTICS v_deleted = ROW_COUNT;
    RETURN v_deleted;
END;
$$;
REVOKE ALL ON FUNCTION private.purge_expired_child_health_pending() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION private.purge_expired_child_health_pending() TO service_role;

SELECT cron.unschedule('child-health-pending-daily')
WHERE EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'child-health-pending-daily');
SELECT cron.schedule(
    'child-health-pending-daily',
    '30 22 * * *',
    $cron$SELECT private.purge_expired_child_health_pending();$cron$
);

-- Account deletion -------------------------------------------------------------------------------------------
-- Same body as 00106; additions: consent columns cleared, consent events and pending data deleted.

CREATE OR REPLACE FUNCTION public.delete_my_account()
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_user UUID := auth.uid();
    v_role TEXT;
    v_children UUID[];
    v_enrollments UUID[];
    v_cancelled INTEGER;
    v_retained BOOLEAN;
    v_email TEXT;
BEGIN
    IF v_user IS NULL THEN
        RAISE EXCEPTION 'Autentificarea este necesară' USING ERRCODE = '42501';
    END IF;
    SELECT role INTO v_role FROM public.profiles
        WHERE id = v_user AND deleted_at IS NULL FOR UPDATE;
    IF v_role IS NULL THEN
        RAISE EXCEPTION 'Contul nu mai există' USING ERRCODE = 'P0002', HINT = 'account_already_deleted';
    END IF;
    IF v_role <> 'PARENT' THEN
        RAISE EXCEPTION 'Doar conturile de părinte se pot șterge din aplicație'
            USING ERRCODE = '42501', HINT = 'account_deletion_parent_only';
    END IF;

    SELECT COALESCE(array_agg(id), '{}') INTO v_children
        FROM public.children WHERE parent_id = v_user;
    SELECT COALESCE(array_agg(id), '{}') INTO v_enrollments
        FROM public.enrollments WHERE child_id = ANY (v_children) OR adult_profile_id = v_user;

    UPDATE public.enrollments SET status = 'CANCELLED'
        WHERE id = ANY (v_enrollments) AND status <> 'CANCELLED';
    GET DIAGNOSTICS v_cancelled = ROW_COUNT;
    UPDATE public.payments SET status = 'FAILED', updated_at = now()
        WHERE enrollment_id = ANY (v_enrollments) AND status = 'PENDING';
    UPDATE public.monthly_payments SET status = 'FAILED'
        WHERE enrollment_id = ANY (v_enrollments) AND status = 'PENDING';

    DELETE FROM public.course_ratings WHERE parent_id = v_user;
    DELETE FROM public.coach_ratings WHERE parent_id = v_user;
    DELETE FROM public.parent_live_location_consents WHERE parent_id = v_user;
    DELETE FROM public.user_recent_locations WHERE user_id = v_user;
    DELETE FROM public.user_announcement_views WHERE user_id = v_user;
    DELETE FROM public.push_devices WHERE user_id = v_user;
    DELETE FROM public.push_preferences WHERE user_id = v_user;
    DELETE FROM public.child_consent_events WHERE parent_id = v_user OR child_id = ANY (v_children);
    DELETE FROM public.child_health_pending WHERE parent_id = v_user OR child_id = ANY (v_children);

    v_retained := EXISTS (SELECT FROM public.payments
            WHERE enrollment_id = ANY (v_enrollments) AND status IN ('SUCCEEDED', 'REFUNDED', 'PARTIAL'))
        OR EXISTS (SELECT FROM public.monthly_payments
            WHERE enrollment_id = ANY (v_enrollments) AND status IN ('SUCCEEDED', 'REFUNDED', 'PARTIAL'))
        OR EXISTS (SELECT FROM public.checkout_acceptances WHERE user_id = v_user)
        OR EXISTS (SELECT FROM public.attendance WHERE child_id = ANY (v_children))
        OR EXISTS (SELECT FROM public.activity_attendance WHERE child_id = ANY (v_children))
        OR EXISTS (SELECT FROM public.attendance_accounting WHERE child_id = ANY (v_children))
        OR EXISTS (SELECT FROM public.camp_participation WHERE enrollment_id = ANY (v_enrollments));

    IF NOT v_retained THEN
        DELETE FROM auth.users WHERE id = v_user;
        RETURN jsonb_build_object('mode', 'deleted', 'cancelledEnrollments', v_cancelled);
    END IF;

    v_email := v_user::TEXT || '@cont-sters.invalid';
    UPDATE public.children SET
        name = 'Copil șters',
        birth_date = date_trunc('year', birth_date)::DATE,
        level = NULL,
        allergies = NULL,
        emergency_contact_name = NULL,
        emergency_phone = NULL,
        gdpr_consent_at = NULL,
        secondary_contact_name = NULL,
        secondary_phone = NULL,
        tshirt_size = NULL,
        photo_storage_path = NULL,
        qr_token = replace(gen_random_uuid()::TEXT, '-', ''),
        photo_consent = NULL,
        pickup_persons = NULL,
        swim_level = NULL,
        medical_notes = NULL,
        dietary_restrictions = NULL,
        health_consent_at = NULL,
        health_consent_version = NULL
        WHERE id = ANY (v_children);
    UPDATE public.attendance SET note = NULL WHERE child_id = ANY (v_children) AND note IS NOT NULL;
    UPDATE public.competition_registrations SET adult_birth_date = NULL WHERE adult_profile_id = v_user;
    UPDATE public.payments SET
        billing_name = NULL, billing_email = NULL, billing_address_line1 = NULL,
        billing_city = NULL, billing_postal_code = NULL, billing_country = NULL, client_secret = NULL
        WHERE enrollment_id = ANY (v_enrollments) AND status NOT IN ('SUCCEEDED', 'REFUNDED', 'PARTIAL');
    UPDATE public.profiles SET
        name = 'Cont șters',
        email = v_email,
        phone = NULL,
        avatar_url = NULL,
        oauth_provider = NULL,
        oauth_provider_id = NULL,
        enabled = false,
        deleted_at = now()
        WHERE id = v_user;

    DELETE FROM auth.identities WHERE user_id = v_user;
    DELETE FROM auth.sessions WHERE user_id = v_user;
    DELETE FROM auth.refresh_tokens WHERE user_id = v_user::TEXT;
    UPDATE auth.users SET
        email = v_email,
        encrypted_password = '',
        phone = NULL,
        raw_user_meta_data = '{}'::JSONB,
        banned_until = now() + INTERVAL '100 years',
        updated_at = now()
        WHERE id = v_user;

    RETURN jsonb_build_object('mode', 'anonymized', 'cancelledEnrollments', v_cancelled);
END;
$$;

REVOKE ALL ON FUNCTION public.delete_my_account() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.delete_my_account() TO authenticated;

NOTIFY pgrst, 'reload schema';

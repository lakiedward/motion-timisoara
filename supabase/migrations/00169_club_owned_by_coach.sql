-- A COACH account may own a club through clubs.owner_user_id (UNIQUE, one club per
-- login). profiles.role stays COACH. Every live object that granted club-owner rights
-- by testing the CLUB role now tests ownership of the specific club instead:
--   - a CLUB account keeps exactly its previous rights;
--   - a COACH who owns club X gets the club rights on X and keeps his coach rights;
--   - a COACH who is only a member of a club (club_coaches) gains nothing.
-- Functions that branched on the role now decide by the entity: the caller passes as
-- the coach of the course/activity/session (unchanged coach rules) or as the owner
-- of its club; club-only restrictions apply only when the coach path does not.
-- Spec: docs/superpowers/specs/2026-12-15-club-from-coach-account.md.

CREATE OR REPLACE FUNCTION private.caller_owns_club(p_club_id UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
    SELECT p_club_id IS NOT NULL
        AND EXISTS (
            SELECT 1 FROM public.clubs c
            WHERE c.id = p_club_id
              AND c.owner_user_id = (SELECT auth.uid())
        )
        AND (SELECT private.caller_is_active())
$$;

REVOKE ALL ON FUNCTION private.caller_owns_club(UUID) FROM PUBLIC, anon, authenticated;

-- Club offers: the owner of the club inserts them, whatever his role (00025, 00069).
DROP POLICY IF EXISTS "camps_insert" ON public.camps;
CREATE POLICY "camps_insert" ON public.camps
    FOR INSERT TO authenticated
    WITH CHECK (
        (SELECT get_my_role()) = 'ADMIN'
        OR (
            club_id IN (SELECT my_club_ids())
            AND coach_id IS NULL
        )
        OR (
            coach_id = (SELECT auth.uid())
            AND club_id IS NULL
            AND (SELECT get_my_role()) = 'COACH'
        )
    );

DROP POLICY IF EXISTS "competitions_insert" ON public.competitions;
CREATE POLICY "competitions_insert" ON public.competitions
    FOR INSERT TO authenticated
    WITH CHECK (
        (SELECT public.get_my_role()) = 'ADMIN'
        OR (
            club_id IN (SELECT public.my_club_ids())
            AND coach_id IS NULL
        )
        OR (
            coach_id = (SELECT auth.uid())
            AND club_id IS NULL
            AND (SELECT public.get_my_role()) = 'COACH'
        )
    );

-- Camp templates (00070): club templates follow club ownership; coach templates are
-- unchanged, so a coach owner sees both his own and his club's templates.
DROP POLICY IF EXISTS camp_templates_select ON public.camp_templates;
CREATE POLICY camp_templates_select ON public.camp_templates
    FOR SELECT TO authenticated
    USING (
        (
            coach_id IS NULL
            AND club_id IN (SELECT public.my_club_ids())
        )
        OR (
            public.get_my_role() IN ('COACH', 'ADMIN')
            AND club_id IS NULL
            AND coach_id = (SELECT auth.uid())
        )
    );

DROP POLICY IF EXISTS camp_templates_insert ON public.camp_templates;
CREATE POLICY camp_templates_insert ON public.camp_templates
    FOR INSERT TO authenticated
    WITH CHECK (
        (
            coach_id IS NULL
            AND club_id IN (SELECT public.my_club_ids())
        )
        OR (
            public.get_my_role() IN ('COACH', 'ADMIN')
            AND club_id IS NULL
            AND coach_id = (SELECT auth.uid())
        )
    );

DROP POLICY IF EXISTS camp_templates_update ON public.camp_templates;
CREATE POLICY camp_templates_update ON public.camp_templates
    FOR UPDATE TO authenticated
    USING (
        (
            coach_id IS NULL
            AND club_id IN (SELECT public.my_club_ids())
        )
        OR (
            public.get_my_role() IN ('COACH', 'ADMIN')
            AND club_id IS NULL
            AND coach_id = (SELECT auth.uid())
        )
    )
    WITH CHECK (
        (
            coach_id IS NULL
            AND club_id IN (SELECT public.my_club_ids())
        )
        OR (
            public.get_my_role() IN ('COACH', 'ADMIN')
            AND club_id IS NULL
            AND coach_id = (SELECT auth.uid())
        )
    );

DROP POLICY IF EXISTS camp_templates_delete ON public.camp_templates;
CREATE POLICY camp_templates_delete ON public.camp_templates
    FOR DELETE TO authenticated
    USING (
        (
            coach_id IS NULL
            AND club_id IN (SELECT public.my_club_ids())
        )
        OR (
            public.get_my_role() IN ('COACH', 'ADMIN')
            AND club_id IS NULL
            AND coach_id = (SELECT auth.uid())
        )
    );

-- A club template needs ownership of p_club_id; a personal template keeps the
-- COACH/ADMIN rule. The template kind is chosen by p_club_id, not by the role.
CREATE OR REPLACE FUNCTION public.save_camp_template(
    p_name TEXT,
    p_club_id UUID,
    p_coach_id UUID,
    p_description TEXT,
    p_rules TEXT,
    p_location_id UUID,
    p_location_text TEXT,
    p_capacity INTEGER,
    p_allow_cash BOOLEAN,
    p_currency TEXT,
    p_camp_requirements JSONB,
    p_age_prices JSONB
)
RETURNS UUID
LANGUAGE plpgsql
SET search_path = ''
AS $$
DECLARE
    v_name TEXT := btrim(coalesce(p_name, ''));
    v_rules TEXT := NULLIF(btrim(coalesce(p_rules, '')), '');
    v_description TEXT := NULLIF(btrim(coalesce(p_description, '')), '');
    v_location_text TEXT := NULLIF(btrim(coalesce(p_location_text, '')), '');
    v_requirements JSONB := coalesce(p_camp_requirements, '[]'::jsonb);
    v_id UUID;
BEGIN
    IF p_club_id IS NOT NULL THEN
        IF p_coach_id IS NOT NULL
           OR NOT EXISTS (SELECT 1 FROM public.my_club_ids() AS club_id WHERE club_id = p_club_id) THEN
            RAISE EXCEPTION 'Nu poti salva un sablon pentru alt organizator' USING ERRCODE = '42501';
        END IF;
    ELSIF public.get_my_role() IN ('COACH', 'ADMIN') THEN
        IF p_coach_id IS DISTINCT FROM (SELECT auth.uid()) THEN
            RAISE EXCEPTION 'Nu poti salva un sablon pentru alt organizator' USING ERRCODE = '42501';
        END IF;
    ELSE
        RAISE EXCEPTION 'Nu poti salva un sablon pentru alt organizator' USING ERRCODE = '42501';
    END IF;

    IF char_length(v_name) < 1 OR char_length(v_name) > 120 THEN
        RAISE EXCEPTION 'Numele sablonului lipseste' USING ERRCODE = 'P0001';
    END IF;
    IF v_rules IS NOT NULL AND char_length(v_rules) > 8000 THEN
        RAISE EXCEPTION 'Regulamentul este prea lung' USING ERRCODE = 'P0001';
    END IF;
    IF p_currency NOT IN ('RON', 'EUR') THEN
        RAISE EXCEPTION 'Moneda sablonului nu este valida' USING ERRCODE = 'P0001';
    END IF;
    IF NOT public.necesar_sablon_tabara_valid(v_requirements) THEN
        RAISE EXCEPTION 'Necesarul nu este valid' USING ERRCODE = 'P0001';
    END IF;
    IF NOT public.preturi_sablon_tabara_valide(p_age_prices) THEN
        RAISE EXCEPTION 'Categoriile de varsta nu sunt valide' USING ERRCODE = 'P0001';
    END IF;

    IF p_club_id IS NOT NULL THEN
        INSERT INTO public.camp_templates (
            club_id, coach_id, name, description, rules, location_id, location_text,
            capacity, allow_cash, currency, camp_requirements, age_prices
        ) VALUES (
            p_club_id, NULL, v_name, v_description, v_rules, p_location_id, v_location_text,
            p_capacity, coalesce(p_allow_cash, false), p_currency, v_requirements, p_age_prices
        )
        ON CONFLICT (club_id, name) WHERE club_id IS NOT NULL
        DO UPDATE SET
            description = EXCLUDED.description,
            rules = EXCLUDED.rules,
            location_id = EXCLUDED.location_id,
            location_text = EXCLUDED.location_text,
            capacity = EXCLUDED.capacity,
            allow_cash = EXCLUDED.allow_cash,
            currency = EXCLUDED.currency,
            camp_requirements = EXCLUDED.camp_requirements,
            age_prices = EXCLUDED.age_prices
        RETURNING id INTO v_id;
    ELSE
        INSERT INTO public.camp_templates (
            club_id, coach_id, name, description, rules, location_id, location_text,
            capacity, allow_cash, currency, camp_requirements, age_prices
        ) VALUES (
            NULL, p_coach_id, v_name, v_description, v_rules, p_location_id, v_location_text,
            p_capacity, coalesce(p_allow_cash, false), p_currency, v_requirements, p_age_prices
        )
        ON CONFLICT (coach_id, name) WHERE coach_id IS NOT NULL
        DO UPDATE SET
            description = EXCLUDED.description,
            rules = EXCLUDED.rules,
            location_id = EXCLUDED.location_id,
            location_text = EXCLUDED.location_text,
            capacity = EXCLUDED.capacity,
            allow_cash = EXCLUDED.allow_cash,
            currency = EXCLUDED.currency,
            camp_requirements = EXCLUDED.camp_requirements,
            age_prices = EXCLUDED.age_prices
        RETURNING id INTO v_id;
    END IF;

    RETURN v_id;
END;
$$;

-- Activity roster (00145): the activity's coach reads it as before; anyone else got
-- through pot_administra_activitate() as owner of the club, which must be approved.
CREATE OR REPLACE FUNCTION public.activity_attendance_roster(p_activity_id UUID)
RETURNS TABLE (child_id UUID, child_name TEXT, child_birth_date DATE, status TEXT)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
    IF (SELECT auth.uid()) IS NULL OR p_activity_id IS NULL
        OR NOT public.pot_administra_activitate(p_activity_id) THEN
        RAISE EXCEPTION 'FORBIDDEN' USING ERRCODE = '42501';
    END IF;
    IF (SELECT public.get_my_role()) IS DISTINCT FROM 'ADMIN' AND NOT EXISTS (
        SELECT 1 FROM public.activities a
        LEFT JOIN public.clubs cl ON cl.id = a.club_id
        WHERE a.id = p_activity_id
          AND (
              ((SELECT public.get_my_role()) = 'COACH' AND a.coach_id = (SELECT auth.uid()))
              OR (cl.approved_at IS NOT NULL AND private.caller_owns_club(cl.id))
          )
    ) THEN
        RAISE EXCEPTION 'FORBIDDEN' USING ERRCODE = '42501';
    END IF;
    RETURN QUERY
        SELECT c.id, c.name::TEXT, c.birth_date, aa.status::TEXT
        FROM public.children c
        LEFT JOIN public.activity_attendance aa
            ON aa.activity_id = p_activity_id AND aa.child_id = c.id
        WHERE EXISTS (
            SELECT 1 FROM public.enrollments e
            WHERE e.kind = 'ACTIVITY' AND e.entity_id = p_activity_id
              AND e.child_id = c.id AND e.status = 'ACTIVE'
        )
        ORDER BY c.name, c.id;
END;
$$;

-- Cash payments list (00132): offers of a club the caller owns, for CLUB and COACH.
CREATE OR REPLACE FUNCTION public.get_cash_payments()
RETURNS TABLE (
    payment_id UUID,
    enrollment_id UUID,
    kind TEXT,
    entity_id UUID,
    offer_title TEXT,
    participant_name TEXT,
    is_adult BOOLEAN,
    sessions INTEGER,
    amount BIGINT,
    currency TEXT,
    status TEXT,
    created_at TIMESTAMPTZ,
    paid_at TIMESTAMPTZ
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_uid UUID := (SELECT auth.uid());
    v_role TEXT;
BEGIN
    SELECT p.role INTO v_role FROM public.profiles p
    WHERE p.id = v_uid AND p.enabled AND p.deleted_at IS NULL;
    IF v_uid IS NULL OR v_role IS NULL OR v_role NOT IN ('COACH', 'CLUB', 'ADMIN') THEN
        RAISE EXCEPTION 'Nu ai acces la plățile cash'
            USING ERRCODE = '42501';
    END IF;

    RETURN QUERY
    WITH offers AS (
        SELECT 'COURSE'::TEXT AS kind, c.id, c.name AS title, c.coach_id, c.club_id
        FROM public.courses c
        UNION ALL
        SELECT 'ACTIVITY', a.id, a.name, a.coach_id, a.club_id
        FROM public.activities a
        UNION ALL
        SELECT 'CAMP', t.id, t.title, t.coach_id, t.club_id
        FROM public.camps t
    )
    SELECT payment.id, enrollment.id, enrollment.kind, enrollment.entity_id,
        offer.title, COALESCE(child.name, adult.name), enrollment.child_id IS NULL,
        CASE WHEN enrollment.kind = 'COURSE'
            THEN (payment.pricing_snapshot->>'quantity')::INTEGER END,
        payment.amount, payment.currency, payment.status,
        payment.created_at, payment.paid_at
    FROM public.payments payment
    JOIN public.enrollments enrollment ON enrollment.id = payment.enrollment_id
    JOIN offers offer ON offer.kind = enrollment.kind AND offer.id = enrollment.entity_id
    LEFT JOIN public.clubs club ON club.id = offer.club_id
    LEFT JOIN public.children child ON child.id = enrollment.child_id
    LEFT JOIN public.profiles adult ON adult.id = enrollment.adult_profile_id
    WHERE payment.method = 'CASH'
      AND enrollment.status <> 'CANCELLED'
      AND (payment.status = 'PENDING'
        OR (payment.status = 'SUCCEEDED' AND payment.paid_at > now() - INTERVAL '90 days'))
      AND (v_role = 'ADMIN'
        OR (v_role = 'COACH' AND offer.coach_id = v_uid)
        OR club.owner_user_id = v_uid)
    ORDER BY payment.status = 'PENDING' DESC, payment.created_at DESC, payment.id;
END;
$$;

-- Attendance (00151 + 00154 window): a COACH passes as the course coach (manual and
-- QR, as before) or, for another coach's course, as owner of its approved club with
-- the club restrictions (no QR). A CLUB account is unchanged.
CREATE OR REPLACE FUNCTION public.record_attendance_transaction(p_actor_id UUID, p_payload JSONB)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $function$
DECLARE
    v_request UUID;
    v_occurrence UUID;
    v_course UUID;
    v_coach UUID;
    v_club_owner UUID;
    v_starts TIMESTAMPTZ;
    v_role TEXT;
    v_status TEXT;
    v_qr TEXT;
    v_bulk BOOLEAN;
    v_children UUID[];
    v_child UUID;
    v_name TEXT;
    v_previous TEXT;
    v_hash TEXT;
    v_receipt public.attendance_operations%ROWTYPE;
    v_accounting public.attendance_accounting%ROWTYPE;
    v_enrollment public.enrollments%ROWTYPE;
    v_enrollments UUID[];
    v_result JSONB;
    v_changed BOOLEAN := false;
BEGIN
    IF p_actor_id IS NULL OR jsonb_typeof(p_payload) IS DISTINCT FROM 'object'
        OR NOT (p_payload ? 'status') THEN
        RAISE EXCEPTION 'INVALID_REQUEST';
    END IF;
    v_request := (p_payload->>'requestId')::UUID;
    v_occurrence := (p_payload->>'occurrenceId')::UUID;
    v_status := p_payload->>'status';
    v_qr := p_payload->>'qrToken';
    v_bulk := p_payload ? 'childIds';
    IF v_request IS NULL OR v_occurrence IS NULL
        OR (v_status IS NOT NULL AND v_status NOT IN ('PRESENT', 'ABSENT'))
        OR (v_qr IS NOT NULL AND (v_qr !~ '^[0-9a-f]{32}$' OR v_status IS DISTINCT FROM 'PRESENT'))
        OR (v_bulk AND (v_status IS DISTINCT FROM 'PRESENT' OR p_payload->'onlyUnmarked' IS DISTINCT FROM 'true'::JSONB))
        OR ((p_payload ? 'childId')::INTEGER + (p_payload ? 'qrToken')::INTEGER + v_bulk::INTEGER <> 1) THEN
        RAISE EXCEPTION 'INVALID_REQUEST';
    END IF;
    SELECT role INTO v_role FROM public.profiles
        WHERE id = p_actor_id AND enabled FOR SHARE;
    IF v_role IS NULL OR v_role NOT IN ('COACH', 'CLUB', 'ADMIN') THEN
        RAISE EXCEPTION 'FORBIDDEN';
    END IF;
    PERFORM pg_advisory_xact_lock(hashtextextended(p_actor_id::TEXT || ':' || v_request::TEXT, 0));
    v_hash := md5(p_payload::TEXT);
    SELECT o.course_id, c.coach_id, o.starts_at,
            (SELECT cl.owner_user_id FROM public.clubs cl
                WHERE cl.id = c.club_id AND cl.approved_at IS NOT NULL)
        INTO v_course, v_coach, v_starts, v_club_owner
        FROM public.course_occurrences o JOIN public.courses c ON c.id = o.course_id
        WHERE o.id = v_occurrence FOR SHARE OF o, c;
    IF NOT FOUND THEN
        RAISE EXCEPTION '%', CASE WHEN v_role = 'CLUB' THEN 'FORBIDDEN' ELSE 'OCCURRENCE_NOT_FOUND' END;
    END IF;
    IF v_role = 'COACH' AND v_coach <> p_actor_id
        AND (v_club_owner IS DISTINCT FROM p_actor_id OR v_qr IS NOT NULL) THEN
        RAISE EXCEPTION 'FORBIDDEN';
    END IF;
    IF v_role = 'CLUB' AND (v_club_owner IS DISTINCT FROM p_actor_id OR v_qr IS NOT NULL) THEN
        RAISE EXCEPTION 'FORBIDDEN';
    END IF;
    SELECT * INTO v_receipt FROM public.attendance_operations
        WHERE actor_id = p_actor_id AND request_id = v_request;
    IF FOUND THEN
        IF v_receipt.payload_hash <> v_hash THEN
            RAISE EXCEPTION 'REQUEST_CONFLICT';
        END IF;
        RETURN v_receipt.result;
    END IF;
    IF v_status IS NOT NULL AND clock_timestamp() < v_starts - INTERVAL '1 hour' THEN
        RAISE EXCEPTION 'TOO_EARLY';
    END IF;
    IF v_qr IS NOT NULL THEN
        SELECT id, name INTO v_child, v_name FROM public.children WHERE qr_token = v_qr FOR SHARE;
        IF NOT FOUND THEN
            RAISE EXCEPTION 'INVALID_QR';
        END IF;
        v_children := ARRAY[v_child];
    ELSIF v_bulk THEN
        IF jsonb_typeof(p_payload->'childIds') IS DISTINCT FROM 'array'
            OR jsonb_array_length(p_payload->'childIds') NOT BETWEEN 1 AND 200 THEN
            RAISE EXCEPTION 'INVALID_REQUEST';
        END IF;
        SELECT array_agg(DISTINCT value::UUID ORDER BY value::UUID) INTO v_children
            FROM jsonb_array_elements_text(p_payload->'childIds');
    ELSE
        v_children := ARRAY[(p_payload->>'childId')::UUID];
    END IF;
    FOREACH v_child IN ARRAY v_children LOOP
        IF v_child IS NULL THEN
            RAISE EXCEPTION 'INVALID_REQUEST';
        END IF;
        PERFORM pg_advisory_xact_lock(hashtextextended(v_occurrence::TEXT || ':' || v_child::TEXT, 1));
        SELECT name INTO v_name FROM public.children WHERE id = v_child FOR SHARE;
        IF NOT FOUND THEN
            RAISE EXCEPTION 'CHILD_NOT_FOUND';
        END IF;
        SELECT status INTO v_previous FROM public.attendance
            WHERE occurrence_id = v_occurrence AND child_id = v_child FOR UPDATE;
        IF v_bulk AND v_previous IS NOT NULL THEN
            CONTINUE;
        END IF;
        INSERT INTO public.attendance_accounting (occurrence_id, child_id)
            VALUES (v_occurrence, v_child) ON CONFLICT (occurrence_id, child_id) DO NOTHING;
        SELECT * INTO v_accounting FROM public.attendance_accounting
            WHERE occurrence_id = v_occurrence AND child_id = v_child FOR UPDATE;
        IF v_qr IS NOT NULL AND v_accounting.qr_processed THEN
            CONTINUE;
        END IF;
        IF v_qr IS NOT NULL AND (v_previous = 'ABSENT' OR
            (v_accounting.manual_override AND v_previous IS DISTINCT FROM 'PRESENT')) THEN
            RAISE EXCEPTION 'MANUAL_OVERRIDE';
        END IF;
        SELECT array_agg(e.id ORDER BY e.id) INTO v_enrollments FROM (
            SELECT id FROM public.enrollments
                WHERE kind = 'COURSE' AND entity_id = v_course AND child_id = v_child AND status = 'ACTIVE'
                ORDER BY id FOR UPDATE
        ) e;
        IF coalesce(cardinality(v_enrollments), 0) = 0 THEN
            RAISE EXCEPTION 'NOT_ENROLLED';
        END IF;
        IF cardinality(v_enrollments) <> 1 THEN
            RAISE EXCEPTION 'AMBIGUOUS_ENROLLMENT';
        END IF;
        SELECT * INTO v_enrollment FROM public.enrollments WHERE id = v_enrollments[1];
        IF v_enrollment.remaining_sessions < 0 OR v_enrollment.sessions_used < 0 THEN
            RAISE EXCEPTION 'INVALID_BALANCE';
        END IF;
        IF v_status = 'PRESENT' AND v_previous IS DISTINCT FROM 'PRESENT' THEN
            v_accounting.debit_monthly_package_id :=
                public.course_session_debit(v_enrollment.id, public.bucharest_date(v_starts));
            v_accounting.debit_enrollment_id := v_enrollment.id;
        ELSIF v_status IS DISTINCT FROM 'PRESENT' AND v_accounting.debit_enrollment_id IS NOT NULL THEN
            PERFORM public.course_session_credit(v_accounting.debit_enrollment_id,
                v_accounting.debit_monthly_package_id);
            v_accounting.debit_enrollment_id := NULL;
            v_accounting.debit_monthly_package_id := NULL;
        END IF;
        IF v_qr IS NULL OR v_previous IS DISTINCT FROM 'PRESENT' THEN
            IF v_status IS NULL THEN
                DELETE FROM public.attendance WHERE occurrence_id = v_occurrence AND child_id = v_child;
            ELSE
                INSERT INTO public.attendance (occurrence_id, child_id, status)
                    VALUES (v_occurrence, v_child, v_status)
                    ON CONFLICT (occurrence_id, child_id) DO UPDATE SET status = EXCLUDED.status;
            END IF;
            v_changed := true;
        END IF;
        UPDATE public.attendance_accounting SET
            debit_enrollment_id = v_accounting.debit_enrollment_id,
            debit_monthly_package_id = v_accounting.debit_monthly_package_id,
            manual_override = manual_override OR v_qr IS NULL,
            qr_processed = qr_processed OR v_qr IS NOT NULL,
            updated_at = now()
            WHERE id = v_accounting.id;
    END LOOP;
    v_result := jsonb_build_object('success', true, 'outcome', CASE WHEN v_changed THEN 'recorded' ELSE 'duplicate' END);
    IF NOT v_bulk THEN
        v_result := v_result || jsonb_build_object('childName', v_name);
    END IF;
    INSERT INTO public.attendance_operations (actor_id, request_id, payload_hash, result)
        VALUES (p_actor_id, v_request, v_hash, v_result);
    RETURN v_result;
EXCEPTION
    WHEN raise_exception THEN
        RETURN jsonb_build_object('success', false, 'code', SQLERRM);
    WHEN invalid_text_representation THEN
        RETURN jsonb_build_object('success', false, 'code', 'INVALID_REQUEST');
END;
$function$;

-- Camp live location staff (00045): the owner of the camp's club, CLUB or COACH.
CREATE OR REPLACE FUNCTION private.is_camp_location_staff(p_actor UUID, p_camp UUID)
RETURNS BOOLEAN LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
    SELECT private.is_camp_location_coach(p_actor, p_camp) OR EXISTS (
        SELECT FROM public.camps c JOIN public.clubs cl ON cl.id = c.club_id
        JOIN public.profiles p ON p.id = cl.owner_user_id
        WHERE c.id = p_camp AND p.id = p_actor AND p.enabled AND p.role IN ('CLUB', 'COACH')
    );
$$;

-- Live location audience (00157): the owner of the session's club sees it whether he
-- is a CLUB or a COACH account; a member coach still sees only his own sessions.
-- private.list_coach_live_locations (00047) filters through this function and its
-- role list already accepts COACH, so it needs no change.
CREATE OR REPLACE FUNCTION private.location_session_audience(p_actor UUID, p_session UUID)
RETURNS BOOLEAN LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
    SELECT EXISTS (
        SELECT FROM public.coach_live_location_sessions s
        JOIN public.profiles p ON p.id = p_actor AND p.enabled
        LEFT JOIN public.course_occurrences o ON o.id = s.occurrence_id
        LEFT JOIN public.courses c ON c.id = o.course_id
        LEFT JOIN public.camps camp ON camp.id = s.camp_id
        WHERE s.id = p_session AND (
            (p.role = 'COACH' AND s.coach_id = p_actor)
            OR (p.role IN ('CLUB', 'COACH') AND EXISTS (SELECT FROM public.clubs cl
                WHERE cl.id = coalesce(c.club_id, camp.club_id) AND cl.owner_user_id = p_actor))
            OR (p.role = 'PARENT' AND (
                (s.camp_id IS NOT NULL AND private.camp_location_parent_eligible(p_actor, s.camp_id))
                OR (s.occurrence_id IS NOT NULL AND private.course_location_parent_can_view(
                    p_actor, s.occurrence_id, c.id, s.include_enrolled_parents))
            ))
        )
    );
$$;

-- Live location read/status (00157): a COACH who owns the session's club may read
-- another coach's session like a CLUB owner. Start, update and stop stay limited to
-- the session's own coach.
CREATE OR REPLACE FUNCTION private.coach_live_location_transaction(p_actor_id UUID, p_payload JSONB)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
    v_action TEXT;
    v_occurrence UUID;
    v_camp UUID;
    v_target_keys TEXT[];
    v_deadline TIMESTAMPTZ;
    v_start_expiry TIMESTAMPTZ;
    v_max_camp_sharing CONSTANT INTERVAL := INTERVAL '8 hours';
    v_session_id UUID;
    v_request_id UUID;
    v_expected_version INTEGER;
    v_role TEXT;
    v_course UUID;
    v_coach UUID;
    v_club UUID;
    v_active BOOLEAN;
    v_starts TIMESTAMPTZ;
    v_opens TIMESTAMPTZ;
    v_ends TIMESTAMPTZ;
    v_now TIMESTAMPTZ;
    v_expiry TIMESTAMPTZ;
    v_session public.coach_live_location_sessions%ROWTYPE;
    v_start public.coach_live_location_starts%ROWTYPE;
    v_location public.coach_live_locations%ROWTYPE;
    v_consent public.parent_live_location_consents%ROWTYPE;
    v_latitude DOUBLE PRECISION;
    v_longitude DOUBLE PRECISION;
    v_accuracy DOUBLE PRECISION;
    v_captured TIMESTAMPTZ;
    v_eligible BOOLEAN;
    v_include_enrolled_parents BOOLEAN;
    v_allowed_keys TEXT[];
BEGIN
    IF p_actor_id IS NULL OR jsonb_typeof(p_payload) IS DISTINCT FROM 'object' THEN
        RETURN jsonb_build_object('success', false, 'code', 'INVALID_REQUEST');
    END IF;
    v_action := p_payload->>'action';
    IF v_action IS NULL OR v_action NOT IN ('start', 'update', 'stop', 'consent', 'read', 'status') THEN
        RETURN jsonb_build_object('success', false, 'code', 'INVALID_REQUEST');
    END IF;
    v_allowed_keys := CASE v_action
        WHEN 'start' THEN ARRAY['action', 'occurrenceId', 'consent', 'requestId', 'includeEnrolledParents']
        WHEN 'status' THEN ARRAY['action', 'occurrenceId']
        WHEN 'update' THEN ARRAY['action', 'occurrenceId', 'sessionId', 'latitude', 'longitude', 'accuracy', 'capturedAt']
        WHEN 'consent' THEN ARRAY['action', 'occurrenceId', 'sessionId', 'consent', 'expectedVersion']
        ELSE ARRAY['action', 'occurrenceId', 'sessionId'] END;
    IF p_payload ? 'campId' THEN
        v_allowed_keys := array_remove(v_allowed_keys, 'occurrenceId') || ARRAY['campId', 'coachId'];
        v_target_keys := ARRAY['campId', 'coachId'];
    ELSE
        v_target_keys := ARRAY['occurrenceId'];
    END IF;
    IF EXISTS (SELECT FROM unnest(v_target_keys) k WHERE jsonb_typeof(p_payload->k) IS DISTINCT FROM 'string')
        OR EXISTS (SELECT FROM jsonb_object_keys(p_payload) AS k(key) WHERE NOT k.key = ANY(v_allowed_keys))
        OR (p_payload ? 'includeEnrolledParents' AND (p_payload ? 'campId'
            OR p_payload->'includeEnrolledParents' IS DISTINCT FROM 'true'::JSONB))
        OR (v_action = 'start' AND jsonb_typeof(p_payload->'requestId') IS DISTINCT FROM 'string')
        OR (v_action NOT IN ('start', 'status') AND jsonb_typeof(p_payload->'sessionId') IS DISTINCT FROM 'string')
        OR (v_action IN ('start', 'consent') AND jsonb_typeof(p_payload->'consent') IS DISTINCT FROM 'boolean') THEN
        RETURN jsonb_build_object('success', false, 'code', 'INVALID_REQUEST');
    END IF;
    v_occurrence := (p_payload->>'occurrenceId')::UUID;
    v_camp := (p_payload->>'campId')::UUID;
    v_include_enrolled_parents := p_payload ? 'includeEnrolledParents';
    IF v_camp IS NOT NULL THEN v_coach := (p_payload->>'coachId')::UUID; END IF;
    v_session_id := (p_payload->>'sessionId')::UUID;
    v_request_id := (p_payload->>'requestId')::UUID;
    IF v_action = 'consent' THEN
        IF jsonb_typeof(p_payload->'expectedVersion') IS DISTINCT FROM 'number' THEN
            RETURN jsonb_build_object('success', false, 'code', 'INVALID_REQUEST');
        END IF;
        IF (p_payload->>'expectedVersion')::NUMERIC NOT BETWEEN 0 AND 2147483646
            OR (p_payload->>'expectedVersion')::NUMERIC <> trunc((p_payload->>'expectedVersion')::NUMERIC) THEN
            RETURN jsonb_build_object('success', false, 'code', 'INVALID_REQUEST');
        END IF;
        v_expected_version := (p_payload->>'expectedVersion')::NUMERIC::INTEGER;
    END IF;
    SELECT role INTO v_role FROM public.profiles WHERE id = p_actor_id AND enabled FOR SHARE;
    IF v_role IS NULL OR v_role NOT IN ('COACH', 'CLUB', 'PARENT') THEN
        RETURN jsonb_build_object('success', false, 'code', 'FORBIDDEN');
    END IF;
    IF v_action = 'start' THEN
        PERFORM pg_advisory_xact_lock(hashtextextended('coach-live-start:' || v_request_id::TEXT, 0));
    END IF;
    PERFORM pg_advisory_xact_lock(hashtextextended('coach-live-location:' || coalesce(v_occurrence::TEXT, v_camp::TEXT || ':' || v_coach::TEXT), 0));
    IF v_camp IS NULL THEN
    SELECT o.course_id, c.coach_id, c.club_id, c.active, o.starts_at, o.ends_at
        INTO v_course, v_coach, v_club, v_active, v_starts, v_ends
        FROM public.course_occurrences o JOIN public.courses c ON c.id = o.course_id
        WHERE o.id = v_occurrence FOR SHARE OF o, c;
    IF NOT FOUND THEN
        RETURN jsonb_build_object('success', false, 'code', 'OCCURRENCE_NOT_FOUND');
    END IF;
    v_opens := v_starts - INTERVAL '30 minutes';
    v_deadline := v_ends + INTERVAL '15 minutes';
    ELSE
        SELECT c.club_id, c.period_start::TIMESTAMP AT TIME ZONE 'Europe/Bucharest',
            (c.period_end + 1)::TIMESTAMP AT TIME ZONE 'Europe/Bucharest'
            INTO v_club, v_starts, v_ends FROM public.camps c WHERE c.id = v_camp FOR SHARE;
        IF NOT FOUND THEN RETURN jsonb_build_object('success', false, 'code', 'CAMP_NOT_FOUND'); END IF;
        PERFORM FROM public.profiles WHERE id = v_coach FOR SHARE;
        PERFORM FROM public.coach_profiles WHERE user_id = v_coach FOR SHARE;
        PERFORM FROM public.camp_coaches cc JOIN public.coach_profiles cp ON cp.id = cc.coach_profile_id
            WHERE cc.camp_id = v_camp AND cp.user_id = v_coach FOR SHARE OF cc;
        v_active := private.is_camp_location_coach(v_coach, v_camp);
        v_opens := v_starts;
        v_deadline := v_ends;
        IF NOT v_active AND NOT (v_action = 'stop' AND v_role = 'COACH' AND v_coach = p_actor_id) THEN
            RETURN jsonb_build_object('success', false, 'code', 'FORBIDDEN');
        END IF;
    END IF;
    IF v_action IN ('start', 'update', 'stop') AND (v_role <> 'COACH' OR v_coach <> p_actor_id) THEN
        RETURN jsonb_build_object('success', false, 'code', 'FORBIDDEN');
    END IF;
    IF v_role = 'COACH' AND v_coach <> p_actor_id AND NOT EXISTS (
        SELECT FROM public.clubs WHERE id = v_club AND owner_user_id = p_actor_id
    ) THEN
        RETURN jsonb_build_object('success', false, 'code', 'FORBIDDEN');
    END IF;
    IF v_role = 'CLUB' AND NOT EXISTS (
        SELECT FROM public.clubs WHERE id = v_club AND owner_user_id = p_actor_id
    ) THEN
        RETURN jsonb_build_object('success', false, 'code', 'FORBIDDEN');
    END IF;
    IF v_action = 'consent' AND v_role <> 'PARENT' THEN
        RETURN jsonb_build_object('success', false, 'code', 'FORBIDDEN');
    END IF;
    SELECT * INTO v_session FROM public.coach_live_location_sessions
        WHERE (occurrence_id = v_occurrence OR (camp_id = v_camp AND coach_id = v_coach)) FOR UPDATE;
    v_now := clock_timestamp();
    v_expiry := LEAST(v_session.expires_at, v_deadline);
    IF v_session.id IS NOT NULL AND (v_now >= v_expiry OR v_session.coach_id <> v_coach
        OR NOT v_active OR v_now < v_opens OR NOT EXISTS (
            SELECT FROM public.profiles WHERE id = v_session.coach_id AND enabled AND role = 'COACH'
        )) THEN
        DELETE FROM public.coach_live_location_sessions WHERE id = v_session.id;
        IF v_action <> 'start' THEN
            RETURN jsonb_build_object('success', false, 'code', 'SESSION_EXPIRED');
        END IF;
        v_session := NULL;
    END IF;
    IF v_action = 'start' THEN
        IF p_payload->'consent' IS DISTINCT FROM 'true'::JSONB THEN
            RETURN jsonb_build_object('success', false, 'code', 'CONSENT_REQUIRED');
        END IF;
        IF NOT v_active OR NOT isfinite(v_starts) OR NOT isfinite(v_ends)
            OR v_now < v_opens OR v_now >= v_deadline
            OR v_ends <= v_starts THEN
            RETURN jsonb_build_object('success', false, 'code', 'SESSION_EXPIRED');
        END IF;
        SELECT * INTO v_start FROM public.coach_live_location_starts WHERE id = v_request_id FOR UPDATE;
        IF v_start.id IS NOT NULL THEN
            IF v_start.coach_id <> p_actor_id OR v_start.occurrence_id IS DISTINCT FROM v_occurrence OR v_start.camp_id IS DISTINCT FROM v_camp THEN
                RETURN jsonb_build_object('success', false, 'code', 'INVALID_REQUEST');
            END IF;
            IF v_session.id IS NULL OR v_start.session_id <> v_session.id THEN
                RETURN jsonb_build_object('success', false, 'code', 'SESSION_NOT_FOUND');
            END IF;
        END IF;
        v_now := clock_timestamp();
        IF v_now >= LEAST(v_session.expires_at, v_deadline) THEN
            DELETE FROM public.coach_live_location_sessions WHERE id = v_session.id;
            RETURN jsonb_build_object('success', false, 'code', 'SESSION_EXPIRED');
        END IF;
        v_start_expiry := CASE WHEN v_camp IS NULL THEN v_deadline ELSE LEAST(v_deadline, v_now + v_max_camp_sharing) END;
        IF v_session.id IS NULL THEN
            INSERT INTO public.coach_live_location_sessions
                (occurrence_id, camp_id, coach_id, consented_at, started_at, expires_at, created_at, updated_at,
                    include_enrolled_parents)
                VALUES (v_occurrence, v_camp, p_actor_id, v_now, v_now, v_start_expiry, v_now, v_now,
                    v_include_enrolled_parents)
                RETURNING * INTO v_session;
        ELSIF v_start.id IS NULL AND v_include_enrolled_parents AND NOT v_session.include_enrolled_parents THEN
            UPDATE public.coach_live_location_sessions SET include_enrolled_parents = true,
                consented_at = v_now, updated_at = v_now WHERE id = v_session.id
                RETURNING * INTO v_session;
        END IF;
        INSERT INTO public.coach_live_location_starts (id, coach_id, occurrence_id, camp_id, session_id, expires_at, created_at)
            VALUES (v_request_id, p_actor_id, v_occurrence, v_camp, v_session.id, v_session.expires_at, v_now)
            ON CONFLICT (id) DO NOTHING;
        IF clock_timestamp() >= LEAST(v_session.expires_at, v_deadline) THEN
            DELETE FROM public.coach_live_location_sessions WHERE id = v_session.id;
            IF v_start.id IS NULL THEN
                DELETE FROM public.coach_live_location_starts WHERE id = v_request_id;
            END IF;
            RETURN jsonb_build_object('success', false, 'code', 'SESSION_EXPIRED');
        END IF;
        RETURN jsonb_build_object('success', true, 'sessionId', v_session.id,
            'expiresAt', LEAST(v_session.expires_at, v_deadline));
    END IF;
    IF v_session.id IS NULL OR (v_action <> 'status' AND v_session.id <> v_session_id) THEN
        RETURN jsonb_build_object('success', false, 'code', 'SESSION_NOT_FOUND');
    END IF;
    IF v_action = 'stop' THEN
        DELETE FROM public.coach_live_location_sessions WHERE id = v_session.id;
        RETURN jsonb_build_object('success', true, 'sessionId', v_session.id);
    END IF;
    IF v_action = 'update' THEN
        IF jsonb_typeof(p_payload->'latitude') IS DISTINCT FROM 'number'
            OR jsonb_typeof(p_payload->'longitude') IS DISTINCT FROM 'number'
            OR jsonb_typeof(p_payload->'accuracy') IS DISTINCT FROM 'number'
            OR jsonb_typeof(p_payload->'capturedAt') IS DISTINCT FROM 'string'
            OR (p_payload->>'capturedAt') !~ '^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?(Z|[+-]\d{2}:\d{2})$' THEN
            RETURN jsonb_build_object('success', false, 'code', 'INVALID_REQUEST');
        END IF;
        v_latitude := (p_payload->>'latitude')::DOUBLE PRECISION;
        v_longitude := (p_payload->>'longitude')::DOUBLE PRECISION;
        v_accuracy := (p_payload->>'accuracy')::DOUBLE PRECISION;
        v_captured := (p_payload->>'capturedAt')::TIMESTAMPTZ;
        IF v_latitude NOT BETWEEN -90 AND 90 OR v_longitude NOT BETWEEN -180 AND 180
            OR v_accuracy NOT BETWEEN 0 AND 10000 OR NOT isfinite(v_captured) THEN
            RETURN jsonb_build_object('success', false, 'code', 'INVALID_REQUEST');
        END IF;
        SELECT * INTO v_location FROM public.coach_live_locations WHERE session_id = v_session.id FOR UPDATE;
        IF v_captured < v_session.started_at OR v_captured < v_now - INTERVAL '2 minutes'
            OR v_captured > v_now + INTERVAL '30 seconds'
            OR (v_location.id IS NOT NULL AND v_captured <= v_location.captured_at) THEN
            RETURN jsonb_build_object('success', false, 'code', 'STALE_LOCATION');
        END IF;
        v_now := clock_timestamp();
        IF v_now >= v_expiry THEN
            DELETE FROM public.coach_live_location_sessions WHERE id = v_session.id;
            RETURN jsonb_build_object('success', false, 'code', 'SESSION_EXPIRED');
        END IF;
        INSERT INTO public.coach_live_locations
            (session_id, latitude, longitude, accuracy, captured_at, created_at, updated_at)
            VALUES (v_session.id, v_latitude, v_longitude, v_accuracy, v_captured, v_now, v_now)
            ON CONFLICT (session_id) DO UPDATE SET latitude = EXCLUDED.latitude,
                longitude = EXCLUDED.longitude, accuracy = EXCLUDED.accuracy,
                captured_at = EXCLUDED.captured_at, updated_at = EXCLUDED.updated_at;
        UPDATE public.coach_live_location_sessions SET updated_at = v_now WHERE id = v_session.id;
        RETURN jsonb_build_object('success', true, 'sessionId', v_session.id, 'expiresAt', v_expiry);
    END IF;
    IF v_role = 'PARENT' THEN
        SELECT * INTO v_consent FROM public.parent_live_location_consents
            WHERE session_id = v_session.id AND parent_id = p_actor_id FOR UPDATE;
        IF v_action = 'consent' AND v_expected_version <> coalesce(v_consent.version, 0) THEN
            RETURN jsonb_build_object('success', false, 'code', 'REQUEST_CONFLICT');
        END IF;
        IF v_camp IS NOT NULL THEN
            v_eligible := private.camp_location_parent_eligible(p_actor_id, v_camp);
        ELSE
            v_eligible := private.course_location_parent_can_view(
                p_actor_id, v_occurrence, v_course, v_session.include_enrolled_parents);
        END IF;
        IF NOT v_eligible
            AND NOT (v_action = 'consent' AND p_payload->'consent' = 'false'::JSONB)
            AND NOT (v_action = 'status' AND v_consent.id IS NOT NULL) THEN
            RETURN jsonb_build_object('success', false, 'code', 'NOT_ELIGIBLE');
        END IF;
        IF v_action = 'consent' THEN
            v_now := clock_timestamp();
            IF v_now >= v_expiry THEN
                DELETE FROM public.coach_live_location_sessions WHERE id = v_session.id;
                RETURN jsonb_build_object('success', false, 'code', 'SESSION_EXPIRED');
            END IF;
            INSERT INTO public.parent_live_location_consents (session_id, parent_id, granted, version, consented_at, created_at)
                VALUES (v_session.id, p_actor_id, (p_payload->>'consent')::BOOLEAN, coalesce(v_consent.version, 0) + 1,
                    CASE WHEN p_payload->'consent' = 'true'::JSONB THEN v_now ELSE v_consent.consented_at END, v_now)
                ON CONFLICT (session_id, parent_id) DO UPDATE SET granted = EXCLUDED.granted,
                    version = EXCLUDED.version, consented_at = EXCLUDED.consented_at
                RETURNING * INTO v_consent;
            IF clock_timestamp() >= v_expiry THEN
                DELETE FROM public.coach_live_location_sessions WHERE id = v_session.id;
                RETURN jsonb_build_object('success', false, 'code', 'SESSION_EXPIRED');
            END IF;
            RETURN jsonb_build_object('success', true, 'sessionId', v_session.id, 'expiresAt', v_expiry,
                'consentVersion', v_consent.version);
        END IF;
        IF v_action <> 'status' AND NOT coalesce(v_consent.granted, false) THEN
            RETURN jsonb_build_object('success', false, 'code', 'CONSENT_REQUIRED');
        END IF;
    END IF;
    IF clock_timestamp() >= v_expiry THEN
        DELETE FROM public.coach_live_location_sessions WHERE id = v_session.id;
        RETURN jsonb_build_object('success', false, 'code', 'SESSION_EXPIRED');
    END IF;
    IF v_action = 'status' THEN
        RETURN jsonb_build_object('success', true, 'sessionId', v_session.id, 'expiresAt', v_expiry)
            || CASE WHEN v_role = 'PARENT' THEN jsonb_build_object('consentVersion', coalesce(v_consent.version, 0),
                'consentGranted', coalesce(v_consent.granted, false)) ELSE '{}'::JSONB END;
    END IF;
    SELECT * INTO v_location FROM public.coach_live_locations WHERE session_id = v_session.id;
    IF clock_timestamp() >= v_expiry THEN
        DELETE FROM public.coach_live_location_sessions WHERE id = v_session.id;
        RETURN jsonb_build_object('success', false, 'code', 'SESSION_EXPIRED');
    END IF;
    RETURN jsonb_build_object('success', true, 'sessionId', v_session.id, 'expiresAt', v_expiry,
        'location', CASE WHEN v_location.id IS NULL THEN NULL ELSE jsonb_build_object(
            'latitude', v_location.latitude, 'longitude', v_location.longitude,
            'accuracy', v_location.accuracy, 'capturedAt', v_location.captured_at,
            'updatedAt', v_location.updated_at) END);
EXCEPTION
    WHEN invalid_text_representation OR invalid_datetime_format OR datetime_field_overflow OR numeric_value_out_of_range THEN
        RETURN jsonb_build_object('success', false, 'code', 'INVALID_REQUEST');
END;
$function$;

-- Club rows are created only by an ADMIN or by service-role paths (register-club,
-- create_own_club). Before, any signed-in user could insert a club owned by himself
-- (00011); with club rights following ownership that would hand a PARENT or COACH
-- camp, competition and template rights on a self-made club, bypassing the CUI check.
DROP POLICY IF EXISTS "clubs_insert" ON public.clubs;
CREATE POLICY "clubs_insert" ON public.clubs
  FOR INSERT TO authenticated
  WITH CHECK ((select public.get_my_role()) = 'ADMIN');

-- A COACH creates his own club without a second login. Called only by an Edge
-- function with the service role after the ANAF lookup of the CUI. The club waits
-- for admin approval: guard_club_approval() leaves service-role inserts as given and
-- approved_at is never set here. profiles.role stays COACH.
CREATE OR REPLACE FUNCTION public.create_own_club(
    p_user_id UUID,
    p_name TEXT,
    p_city TEXT,
    p_phone TEXT,
    p_email TEXT,
    p_company_cui TEXT,
    p_company_name TEXT,
    p_company_address TEXT,
    p_company_reg_number TEXT,
    p_sport_ids UUID[] DEFAULT '{}'
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_profile public.profiles;
    v_coach_profile_id UUID;
    v_sport_ids UUID[] := coalesce(p_sport_ids, '{}');
    v_club_id UUID;
    v_club_name TEXT := btrim(p_name);
BEGIN
    IF p_user_id IS NULL OR p_name IS NULL OR length(btrim(p_name)) < 2
        OR length(btrim(p_name)) > 200
        OR p_company_cui IS NULL OR length(btrim(p_company_cui)) NOT BETWEEN 1 AND 20
        OR length(p_city) > 120 OR length(p_phone) > 50 OR length(p_email) > 320
        OR length(p_company_name) > 300 OR length(p_company_address) > 500
        OR length(p_company_reg_number) > 50
        OR cardinality(v_sport_ids) > 50 OR array_position(v_sport_ids, NULL) IS NOT NULL THEN
        RAISE EXCEPTION 'INVALID_REQUEST' USING ERRCODE = '22023';
    END IF;

    SELECT * INTO v_profile FROM public.profiles WHERE id = p_user_id FOR UPDATE;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'PROFILE_NOT_FOUND' USING ERRCODE = '42501';
    END IF;
    IF NOT v_profile.enabled OR v_profile.deleted_at IS NOT NULL THEN
        RAISE EXCEPTION 'PROFILE_DISABLED' USING ERRCODE = '42501';
    END IF;
    SELECT id INTO v_coach_profile_id FROM public.coach_profiles WHERE user_id = p_user_id;
    IF v_profile.role <> 'COACH' OR v_coach_profile_id IS NULL THEN
        RAISE EXCEPTION 'ROLE_NOT_ELIGIBLE' USING ERRCODE = '42501';
    END IF;
    IF EXISTS (SELECT 1 FROM public.clubs WHERE owner_user_id = p_user_id) THEN
        RAISE EXCEPTION 'CLUB_ALREADY_OWNED' USING ERRCODE = '23514';
    END IF;
    IF EXISTS (
        SELECT 1 FROM unnest(v_sport_ids) AS selected(sport_id)
        WHERE NOT EXISTS (SELECT 1 FROM public.sports s WHERE s.id = selected.sport_id)
    ) THEN
        RAISE EXCEPTION 'INVALID_REQUEST' USING ERRCODE = '22023';
    END IF;

    BEGIN
        INSERT INTO public.clubs (
            owner_user_id, name, city, phone, email,
            company_cui, company_name, company_address, company_reg_number
        ) VALUES (
            p_user_id, v_club_name, nullif(btrim(p_city), ''), nullif(btrim(p_phone), ''),
            nullif(btrim(p_email), ''), btrim(p_company_cui), nullif(btrim(p_company_name), ''),
            nullif(btrim(p_company_address), ''), nullif(btrim(p_company_reg_number), '')
        )
        RETURNING id INTO v_club_id;
    EXCEPTION WHEN unique_violation THEN
        RAISE EXCEPTION 'CLUB_ALREADY_OWNED' USING ERRCODE = '23514';
    END;

    INSERT INTO public.club_sports (club_id, sport_id)
        SELECT v_club_id, sport_id FROM unnest(v_sport_ids) AS selected(sport_id)
        GROUP BY sport_id;
    INSERT INTO public.club_coaches (club_id, coach_profile_id)
        VALUES (v_club_id, v_coach_profile_id)
        ON CONFLICT DO NOTHING;

    RETURN jsonb_build_object('clubId', v_club_id, 'clubName', v_club_name);
END;
$$;

REVOKE ALL ON FUNCTION public.create_own_club(
    UUID, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, UUID[]
) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.create_own_club(
    UUID, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, UUID[]
) TO service_role;

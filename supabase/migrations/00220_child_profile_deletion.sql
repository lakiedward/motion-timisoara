DO $guard$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_attribute WHERE attrelid = 'public.payments'::REGCLASS
        AND attname = 'deposit_paid_at' AND NOT attisdropped) THEN
        RAISE EXCEPTION 'Migrația 00220 se aplică după 00203';
    END IF;
    IF to_regprocedure('private.child_has_history(uuid)') IS NULL THEN
        RAISE EXCEPTION 'Migrația 00220 se aplică după 00218';
    END IF;
    IF to_regprocedure('private.request_payment_release()') IS NULL THEN
        RAISE EXCEPTION 'Migrația 00220 se aplică după 00219';
    END IF;
END;
$guard$;

ALTER TABLE public.children
    ADD COLUMN deleted_at TIMESTAMPTZ,
    ADD CONSTRAINT children_deleted_is_empty CHECK (
        deleted_at IS NULL OR (
            name = 'Copil șters'
            AND extract(doy FROM birth_date) = 1
            AND num_nonnulls(level, allergies, emergency_contact_name, emergency_phone, gdpr_consent_at,
                secondary_contact_name, secondary_phone, tshirt_size, photo_storage_path, photo_consent,
                pickup_persons, swim_level, medical_notes, dietary_restrictions,
                health_consent_at, health_consent_version) = 0
        )
    );

CREATE FUNCTION private.child_deletion_server_only()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
    IF current_user IN ('anon', 'authenticated', 'service_role')
        AND NEW.deleted_at IS DISTINCT FROM (CASE WHEN TG_OP = 'UPDATE' THEN OLD.deleted_at END) THEN
        RAISE EXCEPTION 'Profilul copilului se șterge doar din aplicație'
            USING ERRCODE = '42501', HINT = 'child_deletion_server_only';
    END IF;
    RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION private.child_deletion_server_only() FROM PUBLIC, anon, authenticated;
CREATE TRIGGER children_deletion_server_only BEFORE INSERT OR UPDATE OF deleted_at ON public.children
    FOR EACH ROW EXECUTE FUNCTION private.child_deletion_server_only();

CREATE POLICY children_hide_deleted ON public.children AS RESTRICTIVE
    FOR ALL TO authenticated
    USING (deleted_at IS NULL OR parent_id <> (SELECT auth.uid()));

ALTER POLICY payments_select ON public.payments USING (
    enrollment_id IN (
        SELECT e.id FROM public.enrollments e WHERE e.child_id IN (SELECT public.my_child_ids())
    )
    OR enrollment_id IN (
        SELECT e.id FROM public.enrollments e WHERE e.adult_profile_id = (SELECT auth.uid())
    )
    OR (SELECT public.get_my_role()) = 'ADMIN'
);

ALTER POLICY monthly_payments_select ON public.monthly_payments USING (
    enrollment_id IN (
        SELECT e.id FROM public.enrollments e WHERE e.child_id IN (SELECT public.my_child_ids())
    )
    OR enrollment_id IN (
        SELECT e.id FROM public.enrollments e
        WHERE (e.kind = 'COURSE' AND e.entity_id IN (SELECT id FROM public.courses WHERE coach_id = (SELECT auth.uid())))
           OR (e.kind = 'ACTIVITY' AND e.entity_id IN (SELECT id FROM public.activities WHERE coach_id = (SELECT auth.uid())))
    )
    OR (SELECT public.get_my_role()) = 'ADMIN'
);

ALTER POLICY invoices_select ON public.invoices USING (
    payment_id IN (
        SELECT p.id FROM public.payments p JOIN public.enrollments e ON e.id = p.enrollment_id
        WHERE e.child_id IN (SELECT public.my_child_ids())
    )
    OR payment_id IN (
        SELECT p.id FROM public.payments p JOIN public.enrollments e ON e.id = p.enrollment_id
        WHERE (e.kind = 'COURSE' AND e.entity_id IN (SELECT id FROM public.courses WHERE coach_id = (SELECT auth.uid())))
           OR (e.kind = 'ACTIVITY' AND e.entity_id IN (SELECT id FROM public.activities WHERE coach_id = (SELECT auth.uid())))
    )
    OR (SELECT public.get_my_role()) = 'ADMIN'
);

CREATE OR REPLACE FUNCTION public.get_my_children_camp_attendance()
RETURNS TABLE(id UUID, child_id UUID, camp_id UUID, camp_title TEXT, period_start DATE, period_end DATE,
    arrived_at TIMESTAMPTZ, departed_at TIMESTAMPTZ)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
    SELECT cp.id, e.child_id, cp.camp_id, c.title, c.period_start, c.period_end,
        cp.arrived_at, cp.departed_at
    FROM public.camp_participation cp
    JOIN public.enrollments e ON e.id = cp.enrollment_id AND e.kind = 'CAMP' AND e.entity_id = cp.camp_id
    JOIN public.children ch ON ch.id = e.child_id
    JOIN public.camps c ON c.id = cp.camp_id
    WHERE (SELECT auth.uid()) IS NOT NULL
      AND ch.parent_id = (SELECT auth.uid())
      AND ch.deleted_at IS NULL
    ORDER BY cp.arrived_at DESC;
$$;

CREATE FUNCTION private.refuse_deleted_child_enrollment()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_deleted TIMESTAMPTZ;
BEGIN
    SELECT deleted_at INTO v_deleted FROM public.children WHERE id = NEW.child_id FOR KEY SHARE;
    IF v_deleted IS NOT NULL THEN
        RAISE EXCEPTION 'Profilul copilului a fost șters.' USING ERRCODE = '23514', HINT = 'child_deleted';
    END IF;
    RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION private.refuse_deleted_child_enrollment() FROM PUBLIC, anon, authenticated;
CREATE TRIGGER enrollment_child_not_deleted BEFORE INSERT OR UPDATE OF child_id ON public.enrollments
    FOR EACH ROW WHEN (NEW.child_id IS NOT NULL AND NEW.status <> 'CANCELLED')
    EXECUTE FUNCTION private.refuse_deleted_child_enrollment();

CREATE TRIGGER enrollment_child_not_reopened BEFORE UPDATE OF status ON public.enrollments
    FOR EACH ROW WHEN (NEW.child_id IS NOT NULL AND OLD.status = 'CANCELLED' AND NEW.status <> 'CANCELLED')
    EXECUTE FUNCTION private.refuse_deleted_child_enrollment();

CREATE FUNCTION private.require_child_parent(p_child_id UUID)
RETURNS VOID
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM public.children child
        JOIN public.profiles parent ON parent.id = child.parent_id
        WHERE child.id = p_child_id AND child.deleted_at IS NULL
          AND parent.id = auth.uid() AND parent.enabled AND parent.deleted_at IS NULL
    ) THEN
        RAISE EXCEPTION 'Copilul nu este în contul tău.' USING ERRCODE = '42501';
    END IF;
END;
$$;
REVOKE ALL ON FUNCTION private.require_child_parent(UUID) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION private.refuse_child_with_history()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
    PERFORM 1 FROM public.enrollments WHERE child_id = OLD.id ORDER BY id FOR UPDATE;
    PERFORM 1 FROM public.payments
        WHERE enrollment_id IN (SELECT id FROM public.enrollments WHERE child_id = OLD.id)
          AND status IN ('PENDING', 'FAILED')
        ORDER BY id FOR UPDATE;
    IF EXISTS (SELECT 1 FROM public.profiles WHERE id = OLD.parent_id) THEN
        IF NOT private.child_has_history(OLD.id) THEN RETURN OLD; END IF;
    ELSIF NOT private.child_has_collected_money(OLD.id) THEN
        RETURN OLD;
    END IF;
    RAISE EXCEPTION 'Copilul are plăți sau prezențe, iar profilul nu se poate șterge direct.'
        USING ERRCODE = '23503', HINT = 'child_has_history';
END;
$$;

CREATE FUNCTION private.child_deletion_version(p_child_id UUID)
RETURNS TEXT
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
    SELECT md5(concat(private.child_has_history(p_child_id), jsonb_agg(jsonb_build_array(enrollment.id, enrollment.status,
        (SELECT jsonb_agg(jsonb_build_array(id, status, amount_refunded, deposit_paid_at) ORDER BY id)
            FROM public.payments WHERE enrollment_id = enrollment.id),
        (SELECT jsonb_agg(jsonb_build_array(id, status) ORDER BY id)
            FROM public.monthly_payments WHERE enrollment_id = enrollment.id)) ORDER BY enrollment.id)))
    FROM public.enrollments enrollment WHERE enrollment.child_id = p_child_id
$$;
REVOKE ALL ON FUNCTION private.child_deletion_version(UUID) FROM PUBLIC, anon, authenticated;

CREATE FUNCTION public.get_child_deletion_preview(p_child_id UUID)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
    PERFORM private.require_child_parent(p_child_id);
    RETURN jsonb_build_object(
        'version', private.child_deletion_version(p_child_id),
        'has_history', private.child_has_history(p_child_id),
        'card_payment_pending', EXISTS (
            SELECT 1 FROM public.enrollments enrollment
            JOIN public.payments payment ON payment.enrollment_id = enrollment.id
            WHERE enrollment.child_id = p_child_id AND payment.method = 'CARD' AND payment.amount > 0
              AND payment.gateway_txn_id IS NOT NULL
              AND (payment.status = 'PENDING' OR (payment.status = 'FAILED' AND enrollment.status <> 'CANCELLED'))
        ),
        'active_enrollments', (
            SELECT coalesce(jsonb_agg(jsonb_build_object(
                'title', offer.title,
                'paid', EXISTS (
                    SELECT 1 FROM public.payments payment WHERE payment.enrollment_id = enrollment.id AND (
                        (payment.status IN ('SUCCEEDED', 'PARTIAL') AND payment.amount > payment.amount_refunded)
                        OR (payment.deposit_paid_at IS NOT NULL AND payment.status IN ('PENDING', 'FAILED')
                            AND payment.deposit_amount > payment.amount_refunded)
                    )
                ) OR EXISTS (
                    SELECT 1 FROM public.monthly_payments payment
                    WHERE payment.enrollment_id = enrollment.id AND payment.status IN ('SUCCEEDED', 'PARTIAL')
                )
            ) ORDER BY enrollment.created_at, enrollment.id), '[]'::JSONB)
            FROM public.enrollments enrollment
            JOIN LATERAL (
                SELECT name AS title, 'infinity'::DATE AS last_day FROM public.courses
                    WHERE enrollment.kind = 'COURSE' AND id = enrollment.entity_id
                UNION ALL SELECT name, activity_date FROM public.activities
                    WHERE enrollment.kind = 'ACTIVITY' AND id = enrollment.entity_id
                UNION ALL SELECT title, period_end FROM public.camps
                    WHERE enrollment.kind = 'CAMP' AND id = enrollment.entity_id
                UNION ALL SELECT title, public.bucharest_date(coalesce(end_at, start_at, 'infinity'))
                    FROM public.competitions
                    WHERE enrollment.kind = 'COMPETITION' AND id = enrollment.entity_id
            ) offer ON offer.last_day >= public.bucharest_date(now())
            WHERE enrollment.child_id = p_child_id AND enrollment.status <> 'CANCELLED'
        )
    );
END;
$$;
REVOKE ALL ON FUNCTION public.get_child_deletion_preview(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_child_deletion_preview(UUID) TO authenticated;

CREATE FUNCTION private.reason_without_child(p_reason TEXT, p_name TEXT)
RETURNS TEXT
LANGUAGE sql
IMMUTABLE
SET search_path = ''
AS $$
    WITH words AS (
        SELECT source, regexp_split_to_array(
            regexp_replace(lower(normalize(value, NFD)), '[\u0300-\u036f]', '', 'g'), '[^[:alnum:]]+') AS list
        FROM (VALUES ('reason', p_reason), ('name', p_name)) AS input(source, value)
    )
    SELECT CASE WHEN EXISTS (
        SELECT 1 FROM words, unnest(words.list) AS part
        WHERE words.source = 'name' AND char_length(part) >= 3
          AND part = ANY ((SELECT list FROM words WHERE source = 'reason')::TEXT[])
    ) THEN 'Motiv șters odată cu profilul copilului.' ELSE p_reason END
$$;
REVOKE ALL ON FUNCTION private.reason_without_child(TEXT, TEXT) FROM PUBLIC, anon, authenticated;

CREATE FUNCTION public.delete_child_profile(p_child_id UUID, p_expect_history BOOLEAN, p_version TEXT DEFAULT NULL)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_enrollments UUID[];
    v_name TEXT;
BEGIN
    PERFORM 1 FROM public.profiles WHERE id = auth.uid() FOR SHARE;
    PERFORM private.require_child_parent(p_child_id);
    IF p_expect_history IS NULL THEN
        RAISE EXCEPTION 'Cerere invalidă' USING ERRCODE = '22023', HINT = 'invalid_request';
    END IF;

    PERFORM 1 FROM public.enrollments WHERE child_id = p_child_id ORDER BY id FOR UPDATE;
    BEGIN
        SELECT btrim(name) INTO v_name FROM public.children WHERE id = p_child_id FOR UPDATE NOWAIT;
    EXCEPTION WHEN lock_not_available THEN
        RAISE EXCEPTION 'Datele copilului se actualizează chiar acum. Încearcă din nou în câteva secunde.'
            USING ERRCODE = '22023', HINT = 'child_payment_busy';
    END;
    PERFORM private.require_child_parent(p_child_id);
    SELECT coalesce(array_agg(id), '{}') INTO v_enrollments FROM public.enrollments WHERE child_id = p_child_id;
    PERFORM 1 FROM public.enrollments WHERE id = ANY (v_enrollments) ORDER BY id FOR UPDATE;
    BEGIN
        PERFORM 1 FROM public.payments WHERE enrollment_id = ANY (v_enrollments) ORDER BY id FOR UPDATE NOWAIT;
        PERFORM 1 FROM public.payment_refunds WHERE payment_id IN (
            SELECT id FROM public.payments WHERE enrollment_id = ANY (v_enrollments)) ORDER BY id FOR UPDATE NOWAIT;
    EXCEPTION WHEN lock_not_available THEN
        RAISE EXCEPTION 'O plată a copilului se actualizează chiar acum. Încearcă din nou în câteva secunde.'
            USING ERRCODE = '22023', HINT = 'child_payment_busy';
    END;

    IF private.child_has_history(p_child_id) IS DISTINCT FROM p_expect_history
        OR p_version <> private.child_deletion_version(p_child_id) THEN
        RAISE EXCEPTION 'Situația copilului s-a schimbat. Citește din nou înainte să ștergi.'
            USING ERRCODE = '22023', HINT = 'child_history_changed';
    END IF;
    IF NOT p_expect_history THEN
        DELETE FROM public.children WHERE id = p_child_id;
        RETURN jsonb_build_object('mode', 'deleted');
    END IF;

    UPDATE public.enrollments SET status = 'CANCELLED'
        WHERE id = ANY (v_enrollments) AND status <> 'CANCELLED';
    UPDATE public.payments SET release_requested_at = now(), client_secret = NULL
        WHERE enrollment_id = ANY (v_enrollments) AND method = 'CARD' AND gateway_txn_id IS NOT NULL
          AND status IN ('PENDING', 'FAILED');
    UPDATE public.payments SET status = 'FAILED', client_secret = NULL, updated_at = now()
        WHERE enrollment_id = ANY (v_enrollments) AND status = 'PENDING'
          AND release_requested_at IS NULL AND deposit_paid_at IS NULL;
    UPDATE public.monthly_payments SET status = 'FAILED'
        WHERE enrollment_id = ANY (v_enrollments) AND status = 'PENDING';
    PERFORM private.request_payment_release();

    UPDATE public.payment_refunds refund SET
        description_snapshot = split_part(refund.description_snapshot, ' · ', 1),
        reason = private.reason_without_child(refund.reason, v_name)
        FROM public.payments payment
        WHERE payment.id = refund.payment_id AND payment.enrollment_id = ANY (v_enrollments);
    IF to_regclass('public.camp_cancellations') IS NOT NULL THEN
        EXECUTE 'UPDATE public.camp_cancellations SET reopened_reason = NULL,
            reason = CASE WHEN cancelled_by = ''PARTICIPANT'' OR actor_role = ''PARTICIPANT'' THEN NULL
                ELSE private.reason_without_child(reason, $2) END,
            organizer_reason = private.reason_without_child(organizer_reason, $2),
            retained_reason = private.reason_without_child(retained_reason, $2)
            WHERE enrollment_id = ANY ($1)' USING v_enrollments, v_name;
    END IF;

    DELETE FROM public.child_consent_events WHERE child_id = p_child_id;
    DELETE FROM public.child_health_pending WHERE child_id = p_child_id;
    UPDATE public.attendance SET note = NULL WHERE child_id = p_child_id AND note IS NOT NULL;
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
        health_consent_version = NULL,
        deleted_at = now()
        WHERE id = p_child_id;
    RETURN jsonb_build_object('mode', 'anonymized');
END;
$$;
REVOKE ALL ON FUNCTION public.delete_child_profile(UUID, BOOLEAN, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.delete_child_profile(UUID, BOOLEAN, TEXT) TO authenticated;

NOTIFY pgrst, 'reload schema';

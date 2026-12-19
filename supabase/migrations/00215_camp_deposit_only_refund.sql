CREATE FUNCTION private.collected_amount(p public.payments)
RETURNS BIGINT
LANGUAGE sql
IMMUTABLE
SET search_path = ''
AS $$
    SELECT CASE
        WHEN p.status IN ('SUCCEEDED', 'PARTIAL', 'REFUNDED') THEN p.amount
        WHEN p.deposit_paid_at IS NOT NULL THEN p.deposit_amount
        ELSE 0
    END
$$;
REVOKE ALL ON FUNCTION private.collected_amount(public.payments) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION private.collected_amount(public.payments) TO service_role;

ALTER TABLE public.payment_refunds
    ADD COLUMN confirmed_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
    ADD COLUMN confirmed_role TEXT CHECK (confirmed_role IN ('ADMIN', 'ORGANIZER')),
    ADD COLUMN confirmed_at TIMESTAMPTZ,
    DROP CONSTRAINT payment_refunds_origin_check,
    DROP CONSTRAINT payment_refunds_cash_check,
    ADD CONSTRAINT payment_refunds_origin_check CHECK (origin IN ('ADMIN', 'STRIPE', 'ORGANIZER')),
    ADD CONSTRAINT payment_refunds_cash_check
        CHECK (method = 'CARD' OR (stripe_refund_id IS NULL AND origin IN ('ADMIN', 'ORGANIZER')));

DO $migration$
DECLARE
    patch RECORD;
    source TEXT;
BEGIN
    FOR patch IN SELECT * FROM (VALUES
        ('public.begin_payment_refund(text,uuid,bigint,text,uuid,boolean)', ARRAY[
            ARRAY['SELECT * INTO v_payment FROM public.payments WHERE id = p_source_id FOR UPDATE;',
                'PERFORM 1 FROM public.enrollments enrollment JOIN public.payments payment
            ON payment.enrollment_id = enrollment.id
        WHERE payment.id = p_source_id AND payment.method = ''CASH'' FOR UPDATE OF enrollment;
        SELECT * INTO v_payment FROM public.payments WHERE id = p_source_id FOR UPDATE;'],
            ARRAY['v_payment.status NOT IN (''SUCCEEDED'', ''PARTIAL'', ''REFUNDED'') THEN',
                'v_payment.status NOT IN (''SUCCEEDED'', ''PARTIAL'', ''REFUNDED'') AND v_payment.deposit_paid_at IS NOT NULL
            AND EXISTS (SELECT 1 FROM public.enrollments WHERE id = v_payment.enrollment_id AND status <> ''CANCELLED'') THEN
            RAISE EXCEPTION ''Anulează întâi înscrierea și alege cine s-a retras'' USING ERRCODE = ''22023'';
        END IF;
        IF v_payment.status NOT IN (''SUCCEEDED'', ''PARTIAL'', ''REFUNDED'') AND v_payment.deposit_paid_at IS NULL THEN'],
            ARRAY['v_reserved + p_amount > v_payment.amount THEN',
                'v_reserved + p_amount > private.collected_amount(v_payment) THEN'],
            ARRAY['v_payment.amount - v_reserved', 'private.collected_amount(v_payment) - v_reserved']
        ]),
        ('private.freeze_camp_deposit()', ARRAY[
            ARRAY['THEN ''PARTIAL'' ELSE ''SUCCEEDED'' END;
    END IF;',
                'THEN ''PARTIAL'' ELSE ''SUCCEEDED'' END;
    ELSIF NOT recorded AND OLD.deposit_paid_at IS NOT NULL THEN
      recorded := NEW.status=OLD.status AND NEW.amount_refunded<=OLD.deposit_amount
        AND NEW.amount_refunded=(SELECT coalesce(sum(amount),0) FROM public.payment_refunds
          WHERE payment_id=OLD.id AND status=''succeeded'');
    END IF;']
        ]),
        ('private.audit_admin_refund()', ARRAY[
            ARRAY['SELECT p.amount INTO v_total', 'SELECT private.collected_amount(p) INTO v_total'],
            ARRAY['NEW.origin <> ''ADMIN'' OR NEW.admin_user_id IS NULL',
                'coalesce(NEW.confirmed_role, NEW.origin) <> ''ADMIN'' OR coalesce(NEW.confirmed_by, NEW.admin_user_id) IS NULL'],
            ARRAY['private.write_admin_audit(
        NEW.admin_user_id,', 'private.write_admin_audit(
        coalesce(NEW.confirmed_by, NEW.admin_user_id),']
        ]),
        ('public.admin_audit_log(timestamptz,uuid,text,integer)', ARRAY[
            ARRAY['WHEN l.action IN (''payment.refund'', ''payment.refund_fail'')',
                'WHEN l.action = ''enrollment.cancel'' THEN
                   jsonb_build_object(
                       ''withdrawn_by'', l.metadata -> ''withdrawn_by'',
                       ''owed'', l.metadata -> ''owed'',
                       ''undecided'', l.metadata -> ''undecided'',
                       ''currency'', l.metadata -> ''currency''
                   )
               WHEN l.action = ''enrollment.retain'' THEN
                   jsonb_build_object(''amount'', l.metadata -> ''amount'', ''currency'', l.metadata -> ''currency'')
               WHEN l.action IN (''payment.refund'', ''payment.refund_fail'')']
        ]),
        ('public.delete_my_account()', ARRAY[
            ARRAY['UPDATE public.payments SET status = ''FAILED'', updated_at = now()
        WHERE enrollment_id = ANY (v_enrollments) AND status = ''PENDING'';',
                'UPDATE public.payments SET status = ''FAILED'', updated_at = now()
        WHERE enrollment_id = ANY (v_enrollments) AND status = ''PENDING'' AND deposit_paid_at IS NULL;']
        ]),
        ('public.get_cash_payments()', ARRAY[
            ARRAY['WHEN p.deposit_paid_at IS NOT NULL THEN p.deposit_amount ELSE 0 END',
                'WHEN p.deposit_paid_at IS NOT NULL THEN p.deposit_amount-p.amount_refunded ELSE 0 END']
        ]),
        ('public.get_admin_payments(timestamptz,timestamptz)', ARRAY[
            ARRAY['WHEN p.deposit_paid_at IS NOT NULL THEN p.deposit_amount ELSE 0 END',
                'WHEN p.deposit_paid_at IS NOT NULL THEN p.deposit_amount-p.amount_refunded ELSE 0 END']
        ])
    ) patches(signature, changes) LOOP
        source := replace(pg_get_functiondef(patch.signature::regprocedure), chr(13), '');
        FOR i IN 1..array_length(patch.changes, 1) LOOP
            IF array_length(string_to_array(source, replace(patch.changes[i][1], chr(13), '')), 1) IS DISTINCT FROM 2 THEN
                RAISE EXCEPTION 'Funcția % diferă de cea verificată; revizuiește migrația 00215', patch.signature;
            END IF;
            source := replace(source, replace(patch.changes[i][1], chr(13), ''), patch.changes[i][2]);
        END LOOP;
        EXECUTE source;
    END LOOP;
END;
$migration$;

CREATE FUNCTION private.notify_deposit_change()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_enrollment public.enrollments;
    v_parent UUID;
    v_event TEXT := NEW.id::TEXT || ':' || txid_current()::TEXT;
BEGIN
    IF to_regprocedure('private.notify_organizers(text,uuid,text,text)') IS NULL THEN
        RETURN NULL;
    END IF;
    IF TG_TABLE_NAME = 'payments' THEN
        SELECT * INTO v_enrollment FROM public.enrollments WHERE id = NEW.enrollment_id;
    ELSIF EXISTS (SELECT 1 FROM public.payments
        WHERE enrollment_id = NEW.id AND deposit_paid_at IS NOT NULL) THEN
        v_enrollment := NEW;
    ELSE
        RETURN NULL;
    END IF;
    SELECT coalesce((SELECT parent_id FROM public.children WHERE id = v_enrollment.child_id),
        v_enrollment.adult_profile_id) INTO v_parent;
    IF TG_TABLE_NAME = 'payments' THEN
        PERFORM private.notify_account(v_parent, 'PARENT', 'refund', v_event);
    ELSE
        PERFORM private.notify_account(v_parent, 'PARENT', 'cancellation', v_event);
        PERFORM private.notify_organizers(v_enrollment.kind, v_enrollment.entity_id, 'withdrawal', v_event);
    END IF;
    RETURN NULL;
END;
$$;
REVOKE ALL ON FUNCTION private.notify_deposit_change() FROM PUBLIC, anon, authenticated;

CREATE TRIGGER deposit_refund_notice
    AFTER UPDATE OF amount_refunded ON public.payments
    FOR EACH ROW
    WHEN (NEW.status NOT IN ('PARTIAL', 'REFUNDED') AND NEW.deposit_paid_at IS NOT NULL
        AND NEW.amount_refunded > OLD.amount_refunded)
    EXECUTE FUNCTION private.notify_deposit_change();
CREATE TRIGGER deposit_cancellation_notice
    AFTER UPDATE OF status ON public.enrollments
    FOR EACH ROW
    WHEN (OLD.status = 'PENDING' AND NEW.status = 'CANCELLED' AND NEW.kind = 'CAMP')
    EXECUTE FUNCTION private.notify_deposit_change();

CREATE TABLE public.camp_cancellations (
    enrollment_id UUID PRIMARY KEY REFERENCES public.enrollments(id) ON DELETE CASCADE,
    cancelled_by TEXT CHECK (cancelled_by IN ('PARTICIPANT', 'ORGANIZER')),
    actor_user_id UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
    actor_role TEXT CHECK (actor_role IN ('PARTICIPANT', 'ORGANIZER', 'ADMIN')),
    reason TEXT CHECK (char_length(reason) BETWEEN 3 AND 500),
    cancelled_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    organizer_cancelled_at TIMESTAMPTZ,
    organizer_actor_id UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
    organizer_actor_role TEXT CHECK (organizer_actor_role IN ('ORGANIZER', 'ADMIN')),
    organizer_reason TEXT CHECK (char_length(organizer_reason) BETWEEN 3 AND 500),
    retained_amount BIGINT CHECK (retained_amount > 0),
    retained_reason TEXT CHECK (char_length(retained_reason) BETWEEN 3 AND 500),
    retained_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
    retained_at TIMESTAMPTZ,
    reopened_amount BIGINT,
    reopened_reason TEXT,
    reopened_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
    reopened_at TIMESTAMPTZ,
    CHECK ((retained_amount IS NULL) = (retained_at IS NULL) AND (retained_amount IS NULL) = (retained_reason IS NULL))
);
ALTER TABLE public.camp_cancellations ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.camp_cancellations FROM PUBLIC, anon, authenticated, service_role;

CREATE FUNCTION private.caller_organizes_camp(p_camp_id UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
    SELECT EXISTS (
        SELECT 1 FROM public.camps camp
        LEFT JOIN public.clubs club ON club.id = camp.club_id
        WHERE camp.id = p_camp_id AND (
            (public.get_my_role() IS NOT NULL AND club.owner_user_id = auth.uid())
            OR (public.get_my_role() = 'COACH' AND camp.club_id IS NULL AND camp.coach_id = auth.uid())
        )
    )
$$;
REVOKE ALL ON FUNCTION private.caller_organizes_camp(UUID) FROM PUBLIC, anon, authenticated;

CREATE FUNCTION private.record_camp_cancellation()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_role TEXT := CASE
        WHEN auth.uid() IS NULL THEN NULL
        WHEN public.get_my_role() = 'ADMIN' THEN 'ADMIN'
        WHEN private.caller_organizes_camp(NEW.entity_id) THEN 'ORGANIZER'
        ELSE 'PARTICIPANT' END;
BEGIN
    INSERT INTO public.camp_cancellations (enrollment_id, cancelled_by, actor_user_id, actor_role, organizer_cancelled_at)
        SELECT NEW.id, nullif(v_role, 'ADMIN'), auth.uid(), v_role, CASE WHEN v_role = 'ORGANIZER' THEN now() END
        WHERE EXISTS (SELECT 1 FROM public.payments WHERE enrollment_id = NEW.id AND deposit_paid_at IS NOT NULL)
        ON CONFLICT (enrollment_id) DO NOTHING;
    RETURN NULL;
END;
$$;
REVOKE ALL ON FUNCTION private.record_camp_cancellation() FROM PUBLIC, anon, authenticated;
CREATE TRIGGER camp_cancellation_record
    AFTER UPDATE OF status ON public.enrollments
    FOR EACH ROW
    WHEN (OLD.status <> 'CANCELLED' AND NEW.status = 'CANCELLED' AND NEW.kind = 'CAMP')
    EXECUTE FUNCTION private.record_camp_cancellation();

CREATE FUNCTION private.clear_deleted_cancellation_reason()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
    UPDATE public.camp_cancellations cancellation SET
        reason = CASE WHEN cancellation.cancelled_by = 'PARTICIPANT' OR cancellation.actor_role = 'PARTICIPANT'
            THEN NULL ELSE cancellation.reason END,
        reopened_reason = NULL
        FROM public.enrollments enrollment
        LEFT JOIN public.children child ON child.id = enrollment.child_id
        WHERE enrollment.id = cancellation.enrollment_id
          AND NEW.id IN (enrollment.adult_profile_id, child.parent_id);
    RETURN NULL;
END;
$$;
REVOKE ALL ON FUNCTION private.clear_deleted_cancellation_reason() FROM PUBLIC, anon, authenticated;
CREATE TRIGGER deleted_cancellation_reason
    AFTER UPDATE OF deleted_at ON public.profiles
    FOR EACH ROW
    WHEN (OLD.deleted_at IS NULL AND NEW.deleted_at IS NOT NULL)
    EXECUTE FUNCTION private.clear_deleted_cancellation_reason();

CREATE FUNCTION private.participant_is_deleted(p_enrollment public.enrollments)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
    SELECT EXISTS (
        SELECT 1 FROM public.profiles account
        WHERE account.id = p_enrollment.adult_profile_id AND account.deleted_at IS NOT NULL
    ) OR EXISTS (
        SELECT 1 FROM public.children child
        JOIN public.profiles account ON account.id = child.parent_id
        WHERE child.id = p_enrollment.child_id
          AND (account.deleted_at IS NOT NULL OR to_jsonb(child) ->> 'deleted_at' IS NOT NULL)
    )
$$;
REVOKE ALL ON FUNCTION private.participant_is_deleted(public.enrollments) FROM PUBLIC, anon, authenticated;

CREATE FUNCTION public.cancel_camp_enrollment(
    p_enrollment_id UUID,
    p_reason TEXT DEFAULT NULL,
    p_withdrawn_by TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_role TEXT := public.get_my_role();
    v_enrollment public.enrollments;
    v_camp public.camps;
    v_payment public.payments;
    v_by TEXT;
    v_actor_role TEXT;
    v_late BOOLEAN;
    v_remaining BIGINT;
    v_owed BIGINT := 0;
    v_reason TEXT := nullif(btrim(p_reason), '');
    v_today DATE := public.bucharest_date(now());
BEGIN
    SELECT * INTO v_enrollment FROM public.enrollments
        WHERE id = p_enrollment_id AND kind = 'CAMP' FOR UPDATE;
    v_by := CASE
        WHEN v_role = 'ADMIN' THEN p_withdrawn_by
        WHEN private.caller_organizes_camp(v_enrollment.entity_id) THEN 'ORGANIZER'
        WHEN v_role IS NOT NULL AND (v_enrollment.adult_profile_id = auth.uid() OR EXISTS (
            SELECT 1 FROM public.children WHERE id = v_enrollment.child_id AND parent_id = auth.uid()
        )) THEN 'PARTICIPANT' END;
    IF v_enrollment.id IS NULL OR (v_by IS NULL AND v_role IS DISTINCT FROM 'ADMIN') THEN
        RAISE EXCEPTION 'Nu poți anula această înscriere.' USING ERRCODE = '42501';
    END IF;
    IF v_by IS NULL OR v_by NOT IN ('PARTICIPANT', 'ORGANIZER') THEN
        RAISE EXCEPTION 'Alege cine s-a retras: participantul sau organizatorul.' USING ERRCODE = '22023';
    END IF;

    SELECT * INTO v_camp FROM public.camps WHERE id = v_enrollment.entity_id;
    SELECT * INTO v_payment FROM public.payments
        WHERE enrollment_id = v_enrollment.id AND deposit_amount > 0 FOR UPDATE;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Înscrierea nu are avans și nu se anulează de aici.' USING ERRCODE = '22023';
    END IF;
    SELECT private.collected_amount(v_payment) - coalesce(sum(amount), 0) INTO v_remaining
        FROM public.payment_refunds
        WHERE payment_id = v_payment.id AND status IN ('pending', 'succeeded', 'requires_action');

    v_late := v_enrollment.status = 'CANCELLED';
    IF v_late AND NOT (v_by = 'ORGANIZER' AND EXISTS (SELECT 1 FROM public.camp_cancellations
        WHERE enrollment_id = v_enrollment.id AND organizer_cancelled_at IS NULL)) THEN
        RETURN jsonb_build_object('changed', false, 'owed', 0, 'undecided', v_remaining);
    END IF;
    IF (v_reason IS NULL AND (v_role = 'ADMIN' OR v_by = 'ORGANIZER'))
        OR char_length(v_reason) NOT BETWEEN 3 AND 500 THEN
        RAISE EXCEPTION 'Scrie motivul anulării, între 3 și 500 de caractere.' USING ERRCODE = '22023';
    END IF;
    IF v_role <> 'ADMIN' AND (v_today > v_camp.period_end OR (v_by = 'PARTICIPANT' AND v_today >= v_camp.period_start)) THEN
        RAISE EXCEPTION 'Înscrierea nu se mai poate anula după începerea taberei.' USING ERRCODE = '22023';
    END IF;

    v_actor_role := CASE WHEN v_role = 'ADMIN' THEN 'ADMIN' ELSE v_by END;
    IF v_late THEN
        UPDATE public.camp_cancellations SET organizer_cancelled_at = now(), organizer_actor_id = auth.uid(),
            organizer_actor_role = v_actor_role, organizer_reason = v_reason,
            reopened_amount = retained_amount,
            reopened_reason = CASE WHEN NOT private.participant_is_deleted(v_enrollment) THEN retained_reason END,
            reopened_by = retained_by, reopened_at = retained_at,
            retained_amount = NULL, retained_reason = NULL, retained_by = NULL, retained_at = NULL
            WHERE enrollment_id = v_enrollment.id;
        IF v_role = 'ADMIN' THEN
            PERFORM private.write_admin_audit(auth.uid(), 'enrollment.cancel', 'enrollments', v_enrollment.id,
                jsonb_build_object('withdrawn_by', v_by, 'owed', 0, 'undecided', v_remaining, 'currency', v_payment.currency));
        END IF;
        RETURN jsonb_build_object('changed', false, 'owed', 0, 'undecided', v_remaining);
    END IF;
    INSERT INTO public.camp_cancellations (
        enrollment_id, cancelled_by, actor_user_id, actor_role, reason, organizer_cancelled_at
    ) VALUES (v_enrollment.id, v_by, auth.uid(), v_actor_role, v_reason, CASE WHEN v_by = 'ORGANIZER' THEN now() END);
    IF v_by = 'ORGANIZER' AND v_remaining > 0 THEN
        INSERT INTO public.payment_refunds (
            payment_id, method, amount, currency, reason, status, origin, admin_user_id, admin_name,
            payer_snapshot, description_snapshot, cancel_enrollment
        )
        SELECT v_payment.id, v_payment.method, v_remaining, v_payment.currency, v_reason, 'pending',
            CASE WHEN v_role = 'ADMIN' THEN 'ADMIN' ELSE 'ORGANIZER' END, actor.id, left(actor.name, 200),
            left(coalesce(parent.name, adult.name), 200), left(concat_ws(' · ', 'CAMP', child.name), 300), true
        FROM public.profiles actor
        LEFT JOIN public.children child ON child.id = v_enrollment.child_id
        LEFT JOIN public.profiles parent ON parent.id = child.parent_id
        LEFT JOIN public.profiles adult ON adult.id = v_enrollment.adult_profile_id
        WHERE actor.id = auth.uid();
        v_owed := v_remaining;
    END IF;
    UPDATE public.enrollments SET status = 'CANCELLED' WHERE id = v_enrollment.id;
    IF v_role = 'ADMIN' THEN
        PERFORM private.write_admin_audit(auth.uid(), 'enrollment.cancel', 'enrollments', v_enrollment.id,
            jsonb_build_object('withdrawn_by', v_by, 'owed', v_owed, 'undecided', v_remaining - v_owed,
                'currency', v_payment.currency));
    END IF;
    RETURN jsonb_build_object('changed', true, 'owed', v_owed, 'undecided', v_remaining - v_owed);
END;
$$;

CREATE FUNCTION public.confirm_camp_refund(p_refund_id UUID)
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_enrollment public.enrollments;
    v_refund public.payment_refunds;
BEGIN
    SELECT enrollment.* INTO v_enrollment FROM public.enrollments enrollment
        JOIN public.payments payment ON payment.enrollment_id = enrollment.id
        JOIN public.payment_refunds refund ON refund.payment_id = payment.id
        WHERE refund.id = p_refund_id AND refund.method = 'CASH' AND enrollment.kind = 'CAMP'
        FOR UPDATE OF enrollment;
    IF NOT FOUND OR (public.get_my_role() IS DISTINCT FROM 'ADMIN'
        AND NOT private.caller_organizes_camp(v_enrollment.entity_id)) THEN
        RAISE EXCEPTION 'Nu poți confirma această restituire.' USING ERRCODE = '42501';
    END IF;
    PERFORM 1 FROM public.payments WHERE enrollment_id = v_enrollment.id FOR UPDATE;
    UPDATE public.payment_refunds SET status = 'succeeded', confirmed_by = auth.uid(), confirmed_at = now(),
        confirmed_role = CASE WHEN public.get_my_role() = 'ADMIN' THEN 'ADMIN' ELSE 'ORGANIZER' END
        WHERE id = p_refund_id AND status = 'pending' RETURNING * INTO v_refund;
    IF NOT FOUND THEN RETURN false; END IF;
    PERFORM private.refresh_refunded_total(v_refund.payment_id, NULL);
    RETURN true;
END;
$$;

CREATE FUNCTION public.retain_camp_deposit(p_enrollment_id UUID, p_amount BIGINT, p_reason TEXT)
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_payment public.payments;
    v_undecided BIGINT;
    v_retained BIGINT;
    v_reason TEXT := nullif(btrim(p_reason), '');
BEGIN
    IF public.get_my_role() IS DISTINCT FROM 'ADMIN' THEN
        RAISE EXCEPTION 'Doar un administrator poate decide suma reținută.' USING ERRCODE = '42501';
    END IF;
    IF v_reason IS NULL OR char_length(v_reason) NOT BETWEEN 3 AND 500 THEN
        RAISE EXCEPTION 'Scrie motivul reținerii, între 3 și 500 de caractere.' USING ERRCODE = '22023';
    END IF;
    PERFORM 1 FROM public.enrollments WHERE id = p_enrollment_id AND kind = 'CAMP' AND status = 'CANCELLED' FOR UPDATE;
    SELECT * INTO v_payment FROM public.payments
        WHERE FOUND AND enrollment_id = p_enrollment_id AND deposit_amount > 0 FOR UPDATE;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Anulează întâi înscrierea.' USING ERRCODE = '22023';
    END IF;
    SELECT coalesce(retained_amount, 0) INTO v_retained
        FROM public.camp_cancellations WHERE enrollment_id = p_enrollment_id FOR UPDATE;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Anulează întâi înscrierea.' USING ERRCODE = '22023';
    END IF;
    SELECT private.collected_amount(v_payment) - coalesce(sum(amount), 0) INTO v_undecided
        FROM public.payment_refunds
        WHERE payment_id = v_payment.id AND status IN ('pending', 'succeeded', 'requires_action');
    IF v_retained >= v_undecided AND v_retained > 0 THEN RETURN false; END IF;
    IF v_undecided <= 0 OR p_amount IS DISTINCT FROM v_undecided THEN
        RAISE EXCEPTION 'Suma rămasă s-a schimbat. Verifică din nou.' USING ERRCODE = '22023';
    END IF;
    UPDATE public.camp_cancellations SET retained_amount = p_amount, retained_reason = v_reason,
        retained_by = auth.uid(), retained_at = now() WHERE enrollment_id = p_enrollment_id;
    PERFORM private.write_admin_audit(auth.uid(), 'enrollment.retain', 'enrollments', p_enrollment_id,
        jsonb_build_object('amount', p_amount, 'currency', v_payment.currency));
    RETURN true;
END;
$$;

CREATE FUNCTION public.get_camp_cancellations()
RETURNS TABLE (
    enrollment_id UUID, payment_id UUID, camp_id UUID, camp_title TEXT, participant_name TEXT,
    cancelled_by TEXT, reason TEXT, cancelled_at TIMESTAMPTZ, organizer_cancelled_at TIMESTAMPTZ,
    currency TEXT, collected_amount BIGINT, returned_amount BIGINT,
    owed_refund_id UUID, owed_amount BIGINT, undecided_amount BIGINT, retained_amount BIGINT, retained_reason TEXT, deposit_terms JSONB, history JSONB
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
    SELECT enrollment.id, payment.id, camp.id, camp.title, coalesce(child.name, adult.name),
        cancellation.cancelled_by, cancellation.reason, cancellation.cancelled_at,
        cancellation.organizer_cancelled_at, payment.currency, private.collected_amount(payment),
        payment.amount_refunded, owed.id, coalesce(owed.amount, 0),
        held.amount - least(coalesce(cancellation.retained_amount, 0), held.amount),
        least(coalesce(cancellation.retained_amount, 0), held.amount), cancellation.retained_reason,
        to_jsonb(payment) -> 'deposit_terms',
        (SELECT coalesce(jsonb_agg(jsonb_build_object(
                'event', entry.event, 'at', entry.at, 'role', entry.role,
                'name', CASE WHEN viewer.staff THEN actor.name END,
                'reason', CASE WHEN viewer.staff OR entry.refund_id IS NULL THEN entry.reason END,
                'refund_id', entry.refund_id, 'amount', entry.amount, 'status', entry.status
            ) ORDER BY entry.at, entry.position, entry.amount), '[]'::jsonb)
            FROM (
                SELECT 1, 'cancelled', cancellation.cancelled_at, cancellation.actor_role, cancellation.actor_user_id,
                    cancellation.reason, NULL::UUID, NULL::BIGINT, NULL::TEXT
                    WHERE cancellation.enrollment_id IS NOT NULL
                UNION ALL SELECT 2, 'organizer_cancelled', cancellation.organizer_cancelled_at,
                    cancellation.organizer_actor_role, cancellation.organizer_actor_id,
                    cancellation.organizer_reason, NULL, NULL, NULL
                    WHERE cancellation.organizer_actor_role IS NOT NULL
                UNION ALL SELECT 3, 'refund', refund.created_at, refund.origin, refund.admin_user_id,
                    refund.reason, refund.id, refund.amount, refund.status
                    FROM public.payment_refunds refund WHERE refund.payment_id = payment.id
                UNION ALL SELECT 5, 'retained', cancellation.retained_at, 'ADMIN', cancellation.retained_by,
                    cancellation.retained_reason, NULL, cancellation.retained_amount, NULL
                    WHERE cancellation.retained_at IS NOT NULL
                UNION ALL SELECT 5, 'retained', cancellation.reopened_at, 'ADMIN', cancellation.reopened_by,
                    cancellation.reopened_reason, NULL, cancellation.reopened_amount, NULL
                    WHERE cancellation.reopened_at IS NOT NULL
                UNION ALL SELECT 4, 'refund_confirmed', refund.confirmed_at, refund.confirmed_role, refund.confirmed_by,
                    NULL, refund.id, refund.amount, refund.status
                    FROM public.payment_refunds refund
                    WHERE refund.payment_id = payment.id AND refund.confirmed_at IS NOT NULL
            ) entry(position, event, at, role, actor_id, reason, refund_id, amount, status)
            LEFT JOIN public.profiles actor ON actor.id = entry.actor_id)
    FROM public.enrollments enrollment
    JOIN public.payments payment ON payment.enrollment_id = enrollment.id
        AND payment.deposit_amount > 0 AND private.collected_amount(payment) > 0
    JOIN public.camps camp ON camp.id = enrollment.entity_id
    LEFT JOIN public.camp_cancellations cancellation ON cancellation.enrollment_id = enrollment.id
    LEFT JOIN public.children child ON child.id = enrollment.child_id
    LEFT JOIN public.profiles adult ON adult.id = enrollment.adult_profile_id
    LEFT JOIN LATERAL (
        SELECT refund.id, refund.amount FROM public.payment_refunds refund
        WHERE refund.payment_id = payment.id AND refund.status = 'pending' LIMIT 1
    ) owed ON true
    CROSS JOIN LATERAL (
        SELECT private.collected_amount(payment) - payment.amount_refunded - coalesce(owed.amount, 0) AS amount
    ) held
    CROSS JOIN LATERAL (
        SELECT public.get_my_role() = 'ADMIN' OR private.caller_organizes_camp(camp.id) AS staff
    ) viewer
    WHERE enrollment.kind = 'CAMP' AND enrollment.status = 'CANCELLED'
      AND public.get_my_role() IS NOT NULL
      AND (viewer.staff OR enrollment.adult_profile_id = auth.uid() OR child.parent_id = auth.uid())
    ORDER BY owed.id IS NULL, cancellation.cancelled_at DESC NULLS LAST, enrollment.id
$$;

REVOKE ALL ON FUNCTION public.cancel_camp_enrollment(UUID, TEXT, TEXT), public.confirm_camp_refund(UUID),
    public.retain_camp_deposit(UUID, BIGINT, TEXT), public.get_camp_cancellations() FROM PUBLIC, anon, service_role;
GRANT EXECUTE ON FUNCTION public.cancel_camp_enrollment(UUID, TEXT, TEXT), public.confirm_camp_refund(UUID),
    public.retain_camp_deposit(UUID, BIGINT, TEXT), public.get_camp_cancellations() TO authenticated;

NOTIFY pgrst, 'reload schema';

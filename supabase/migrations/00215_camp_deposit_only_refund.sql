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
                'v_payment.status NOT IN (''SUCCEEDED'', ''PARTIAL'', ''REFUNDED'') AND v_payment.deposit_paid_at IS NULL THEN'],
            ARRAY['v_reserved + p_amount > v_payment.amount THEN',
                'v_reserved + p_amount > private.collected_amount(v_payment) THEN'],
            ARRAY['v_payment.amount - v_reserved', 'private.collected_amount(v_payment) - v_reserved'],
            ARRAY['COALESCE(p_cancel_enrollment, false) AND v_reserved + p_amount = v_payment.amount',
                'v_payment.status NOT IN (''SUCCEEDED'', ''PARTIAL'', ''REFUNDED'')
                OR (COALESCE(p_cancel_enrollment, false) AND v_reserved + p_amount = v_payment.amount)']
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
            ARRAY['SELECT p.amount INTO v_total', 'SELECT private.collected_amount(p) INTO v_total']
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

CREATE FUNCTION public.cancel_camp_enrollment(p_enrollment_id UUID, p_reason TEXT DEFAULT NULL)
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
    v_organizer BOOLEAN;
    v_remaining BIGINT;
    v_reason TEXT := btrim(coalesce(p_reason, ''));
    v_refunded BIGINT := 0;
    v_today DATE := public.bucharest_date(now());
BEGIN
    SELECT * INTO v_enrollment FROM public.enrollments
        WHERE id = p_enrollment_id AND kind = 'CAMP' FOR UPDATE;
    SELECT * INTO v_camp FROM public.camps WHERE id = v_enrollment.entity_id;
    v_organizer := v_role = 'ADMIN'
        OR EXISTS (SELECT 1 FROM public.clubs WHERE id = v_camp.club_id AND owner_user_id = auth.uid())
        OR (v_role = 'COACH' AND v_camp.club_id IS NULL AND v_camp.coach_id = auth.uid());
    IF v_camp.id IS NULL OR v_role IS NULL OR (v_organizer IS NOT TRUE
        AND v_enrollment.adult_profile_id IS DISTINCT FROM auth.uid()
        AND NOT EXISTS (SELECT 1 FROM public.children
            WHERE id = v_enrollment.child_id AND parent_id = auth.uid())) THEN
        RAISE EXCEPTION 'Nu poți anula această înscriere.' USING ERRCODE = '42501';
    END IF;

    SELECT * INTO v_payment FROM public.payments
        WHERE enrollment_id = v_enrollment.id AND deposit_amount > 0 FOR UPDATE;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Înscrierea nu are avans și nu se anulează de aici.' USING ERRCODE = '22023';
    END IF;
    v_remaining := private.collected_amount(v_payment) - v_payment.amount_refunded;

    IF v_enrollment.status = 'CANCELLED' THEN
        RETURN jsonb_build_object('changed', false, 'refunded', 0, 'remaining', v_remaining);
    END IF;
    IF v_organizer AND char_length(v_reason) NOT BETWEEN 3 AND 500 THEN
        RAISE EXCEPTION 'Scrie motivul anulării, între 3 și 500 de caractere.' USING ERRCODE = '22023';
    END IF;
    IF (v_organizer AND v_today > v_camp.period_end) OR (NOT v_organizer AND v_today >= v_camp.period_start) THEN
        RAISE EXCEPTION 'Înscrierea nu se mai poate anula după începerea taberei.' USING ERRCODE = '22023';
    END IF;

    IF v_organizer AND v_remaining > 0 THEN
        INSERT INTO public.payment_refunds (
            payment_id, method, amount, currency, reason, status, origin, admin_user_id, admin_name,
            payer_snapshot, description_snapshot, cancel_enrollment
        )
        SELECT v_payment.id, v_payment.method, v_remaining, v_payment.currency, v_reason, 'succeeded',
            CASE WHEN v_role = 'ADMIN' THEN 'ADMIN' ELSE 'ORGANIZER' END, actor.id, left(actor.name, 200),
            left(coalesce(parent.name, adult.name), 200), left(concat_ws(' · ', 'CAMP', child.name), 300), true
        FROM public.profiles actor
        LEFT JOIN public.children child ON child.id = v_enrollment.child_id
        LEFT JOIN public.profiles parent ON parent.id = child.parent_id
        LEFT JOIN public.profiles adult ON adult.id = v_enrollment.adult_profile_id
        WHERE actor.id = auth.uid();
        PERFORM private.refresh_refunded_total(v_payment.id, NULL);
        v_refunded := v_remaining;
    END IF;
    UPDATE public.enrollments SET status = 'CANCELLED' WHERE id = v_enrollment.id;
    RETURN jsonb_build_object('changed', true, 'refunded', v_refunded, 'remaining', v_remaining - v_refunded);
END;
$$;
REVOKE ALL ON FUNCTION public.cancel_camp_enrollment(UUID, TEXT) FROM PUBLIC, anon, service_role;
GRANT EXECUTE ON FUNCTION public.cancel_camp_enrollment(UUID, TEXT) TO authenticated;

NOTIFY pgrst, 'reload schema';

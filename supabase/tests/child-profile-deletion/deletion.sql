BEGIN;
CREATE FUNCTION public.test_call(actor INT, statement TEXT) RETURNS JSONB LANGUAGE plpgsql AS $$
DECLARE result JSONB;
BEGIN
    PERFORM set_config('request.jwt.claim.sub', public.test_id(actor)::TEXT, true);
    SET LOCAL ROLE authenticated;
    EXECUTE statement INTO result;
    RESET ROLE;
    RETURN result;
EXCEPTION WHEN OTHERS THEN
    RESET ROLE;
    RETURN jsonb_build_object('code', SQLSTATE, 'message', SQLERRM);
END $$;
CREATE FUNCTION public.test_delete(actor INT, child UUID, history TEXT) RETURNS JSONB LANGUAGE sql AS $$
    SELECT public.test_call(actor, format('SELECT public.delete_child_profile(%L, %s)', child, history))
$$;
CREATE FUNCTION public.test_state(child UUID) RETURNS TEXT LANGUAGE sql AS $$
    SELECT md5(concat((SELECT jsonb_agg(to_jsonb(c)) FROM public.children c WHERE id = child),
        (SELECT jsonb_agg(to_jsonb(e) ORDER BY id) FROM public.enrollments e WHERE child_id = child),
        (SELECT jsonb_agg(to_jsonb(p) ORDER BY p.id) FROM public.payments p JOIN public.enrollments e ON e.id = enrollment_id WHERE child_id = child)))
$$;
DO $$
DECLARE scenario RECORD; child UUID; enrollment UUID; payment public.payments; before public.payments; preview JSONB;
    result JSONB; state TEXT; was_active BOOLEAN; refund public.payment_refunds; notices INT; viewer INT;
BEGIN
    FOR scenario IN SELECT * FROM (VALUES
        ('Renunțare Ana', 'Ana-Maria Pop', true), ('Renunțare MARIA', 'Ana-Maria Pop', true),
        ('Plata lui Ștefan', 'Stefan Pop', true), ('plata lui stefan', 'Ștefan Pop', true),
        (normalize('Pentru Ștefăniță', NFD), 'ștefăniță', true), ('Cost (pop).', 'Ana (Pop)', true),
        ('Prietena Anamaria', 'Ana-Maria Pop', false), ('Popas anulat', 'Ana-Maria Pop', false),
        ('Bo a renunțat', 'Bo Pop', false), ('Bo Pop a renunțat', 'Bo Pop', true),
        ('Ploaie', 'Ana', false), ('Ploaie', '', false), (NULL, 'Ana', false)) AS rule(reason, name, hit) LOOP
        ASSERT private.reason_without_child(scenario.reason, scenario.name) IS NOT DISTINCT FROM
            CASE WHEN scenario.hit THEN 'Motiv șters odată cu profilul copilului.' ELSE scenario.reason END, to_jsonb(scenario)::TEXT;
    END LOOP;
    FOR scenario IN SELECT * FROM public.test_cases ORDER BY i LOOP
        child := public.test_id(100 + scenario.i);
        enrollment := public.test_id(200 + scenario.i);
        state := public.test_state(child);
        SELECT * INTO before FROM public.payments WHERE enrollment_id = enrollment;
        was_active := EXISTS (SELECT 1 FROM public.enrollments WHERE id = enrollment AND status = 'ACTIVE');

        preview := public.test_call(1, format('SELECT public.get_child_deletion_preview(%L)', child));
        ASSERT preview ->> 'version' ~ '^[0-9a-f]{32}$' AND preview - 'version' = jsonb_build_object('has_history', scenario.kept,
            'card_payment_pending', coalesce(scenario.label IN ('card pending', 'card failed'), false),
            'active_enrollments', CASE WHEN scenario.kind IS NULL THEN '[]'::JSONB ELSE jsonb_build_array(jsonb_build_object(
                'title', CASE scenario.kind WHEN 'COURSE' THEN 'Curs' WHEN 'ACTIVITY' THEN 'Activitate'
                    WHEN 'CAMP' THEN 'Tabără' ELSE 'Concurs' END,
                'paid', scenario.label IN ('cash paid', 'card paid', 'partly refunded', 'deposit paid'))) END),
            format('%s %s preview %s', scenario.kind, scenario.label, preview);

        FOR actor IN 2..4 LOOP
            ASSERT public.test_call(actor, format('SELECT public.get_child_deletion_preview(%L)', child)) ->> 'code' = '42501';
            ASSERT public.test_delete(actor, child, scenario.kept::TEXT) ->> 'code' = '42501';
        END LOOP;
        result := public.test_delete(1, child, (NOT scenario.kept)::TEXT);
        ASSERT result = '{"code": "22023", "message": "Situația copilului s-a schimbat. Citește din nou înainte să ștergi."}', result;
        ASSERT public.test_delete(1, child, 'NULL') ->> 'code' = '22023';
        ASSERT public.test_state(child) = state, 'A refused deletion changed data';

        SELECT count(*) INTO notices FROM private.notification_inbox WHERE recipient = public.test_id(4) AND kind = 'withdrawal';
        IF scenario.kept THEN
            INSERT INTO public.invoices(payment_id, invoice_type, issuer_type)
                SELECT id, 'CAMP', 'PLATFORM' FROM public.payments WHERE enrollment_id = enrollment;
            INSERT INTO public.monthly_payments(enrollment_id, month_year, method, status) VALUES (enrollment, '2026-12', 'CASH', 'PENDING');
            preview := public.test_call(1, format('SELECT public.get_child_deletion_preview(%L)', child));
        END IF;
        IF scenario.label = 'card pending' THEN
            UPDATE public.payments SET status = 'SUCCEEDED' WHERE id = before.id;
            ASSERT public.test_delete(1, child, format('true, %L', preview ->> 'version')) ->> 'message' LIKE '%s-a schimbat%',
                'A payment confirmed after the preview was not noticed';
            UPDATE public.payments SET status = before.status WHERE id = before.id;
        END IF;
        result := public.test_delete(1, child, format('%L, %L', scenario.kept, preview ->> 'version'));
        ASSERT result = jsonb_build_object('mode', CASE WHEN scenario.kept THEN 'anonymized' ELSE 'deleted' END),
            format('%s %s: %s', scenario.kind, scenario.label, result);
        ASSERT public.test_delete(1, child, scenario.kept::TEXT) ->> 'code' = '42501';
        ASSERT NOT EXISTS (SELECT 1 FROM public.child_consent_events WHERE child_id = child)
            AND NOT EXISTS (SELECT 1 FROM public.child_health_pending WHERE child_id = child);
        IF NOT scenario.kept THEN
            ASSERT NOT EXISTS (SELECT 1 FROM public.children WHERE id = child)
                AND NOT EXISTS (SELECT 1 FROM public.enrollments WHERE id = enrollment);
            CONTINUE;
        END IF;

        ASSERT (SELECT name = 'Copil șters' AND birth_date = DATE '2016-01-01' AND deleted_at IS NOT NULL
            AND allergies IS NULL AND photo_storage_path IS NULL AND emergency_phone IS NULL FROM public.children WHERE id = child);
        ASSERT NOT EXISTS (SELECT 1 FROM public.attendance WHERE child_id = child AND note IS NOT NULL);
        ASSERT (SELECT status = 'CANCELLED' FROM public.enrollments WHERE id = enrollment);
        SELECT count(*) - notices INTO notices FROM private.notification_inbox
            WHERE recipient = public.test_id(4) AND kind = 'withdrawal';
        ASSERT notices >= was_active::INT, format('%s %s: the organizer was not told', scenario.kind, scenario.label);
        SELECT * INTO payment FROM public.payments WHERE enrollment_id = enrollment;
        ASSERT payment.amount = before.amount AND payment.status = before.status
            AND payment.amount_refunded = before.amount_refunded
            AND payment.deposit_paid_at IS NOT DISTINCT FROM before.deposit_paid_at
            AND (payment.release_requested_at IS NOT NULL) = (scenario.label IN ('card pending', 'card failed'))
            AND (payment.client_secret IS NULL OR payment.status = 'SUCCEEDED'),
            format('%s %s payment %s', scenario.kind, scenario.label, to_jsonb(payment));
        SELECT * INTO refund FROM public.payment_refunds WHERE payment_id = payment.id;
        ASSERT refund.id IS NULL OR (refund.description_snapshot = 'CAMP' AND coalesce(refund.payer_snapshot, 'Nume 1') = 'Nume 1'
            AND refund.reason = 'Motiv șters odată cu profilul copilului.'), to_jsonb(refund)::TEXT;

        ASSERT public.test_call(1, format('SELECT to_jsonb(count(*)) FROM public.children WHERE id = %L', child)) = '0';
        ASSERT public.test_call(3, format('SELECT to_jsonb(count(*)) FROM public.children WHERE id = %L', child)) = '1';
        ASSERT public.test_call(4, format('SELECT to_jsonb(count(*)) FROM public.children WHERE id = %L', child)) = '0';
        ASSERT public.test_call(2, format('SELECT to_jsonb(count(*)) FROM public.payments WHERE enrollment_id = %L', enrollment)) = '0';
        ASSERT public.test_call(1, format('SELECT to_jsonb(count(*)) FROM public.payments WHERE enrollment_id = %L', enrollment)) = '1';
        ASSERT public.test_call(1, format('SELECT to_jsonb(count(*)) FROM public.enrollments WHERE id = %L', enrollment)) = '1';
        FOREACH viewer IN ARRAY ARRAY[1, 2] LOOP
            ASSERT public.test_call(viewer, format('SELECT to_jsonb(count(*)) FROM public.invoices WHERE payment_id = %L', payment.id)) = to_jsonb(2 - viewer);
            ASSERT public.test_call(viewer, format('SELECT to_jsonb(count(*)) FROM public.monthly_payments WHERE enrollment_id = %L', enrollment)) = to_jsonb(2 - viewer);
        END LOOP;
        ASSERT public.test_call(1, 'SELECT to_jsonb(count(*)) FROM public.get_my_children_camp_attendance() WHERE child_id = ' || quote_literal(child)) = '0';
        BEGIN
            UPDATE public.enrollments SET status = 'ACTIVE' WHERE id = enrollment;
            RAISE EXCEPTION 'A deleted child was enrolled again';
        EXCEPTION WHEN check_violation THEN NULL;
        END;
        ASSERT public.test_call(3, format('UPDATE public.children SET name = %L WHERE id = %L RETURNING to_jsonb(true)', 'Ana', child)) ->> 'code' = '23514';
        ASSERT public.test_call(3, format('UPDATE public.children SET deleted_at = NULL WHERE id = %L RETURNING to_jsonb(true)', child)) ->> 'code' = '42501';
        ASSERT public.test_call(1, format('SELECT to_jsonb(public.set_child_health_consent(%L, true, %L))', child, '1.0')) ->> 'code' = '23514';
    END LOOP;
    ASSERT public.test_call(2, format('UPDATE public.children SET deleted_at = now() WHERE id = %L RETURNING to_jsonb(true)', public.test_id(501))) ->> 'code' = '42501';
    ASSERT public.test_call(2, format('INSERT INTO public.children(parent_id, name, birth_date, deleted_at) VALUES (%L, %L, %L, now()) RETURNING to_jsonb(true)',
        public.test_id(2), 'Copil șters', '2016-01-01')) ->> 'code' = '42501';
    ASSERT NOT has_function_privilege('anon', 'public.delete_child_profile(uuid,boolean,text)', 'EXECUTE')
        AND NOT has_function_privilege('anon', 'public.get_child_deletion_preview(uuid)', 'EXECUTE')
        AND NOT has_function_privilege('authenticated', 'private.require_child_parent(uuid)', 'EXECUTE');

    UPDATE public.camps SET period_start = current_date - 5, period_end = current_date - 1;
    INSERT INTO public.children(id, parent_id, name, birth_date) VALUES (public.test_id(601), public.test_id(1), 'Ion', DATE '2016-05-17');
    SET LOCAL session_replication_role = replica;
    INSERT INTO public.enrollments(id, kind, entity_id, child_id, status)
        VALUES (public.test_id(602), 'CAMP', public.test_id(10), public.test_id(601), 'ACTIVE');
    SET LOCAL session_replication_role = origin;
    ASSERT public.test_call(1, format('SELECT public.get_child_deletion_preview(%L)', public.test_id(601))) -> 'active_enrollments' = '[]';
    ASSERT public.test_call(1, 'SELECT public.delete_my_account()') ->> 'mode' = 'anonymized';
    ASSERT (SELECT count(*) = (SELECT count(*) FROM public.test_cases WHERE kept) FROM public.children
        WHERE parent_id = public.test_id(1) AND deleted_at IS NOT NULL);
END $$;
ROLLBACK;

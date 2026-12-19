DO $guard$
BEGIN
    IF (SELECT count(*) FROM pg_attribute WHERE attrelid = 'public.payments'::REGCLASS AND NOT attisdropped
        AND attname IN ('deposit_paid_at', 'release_confirmed_at')) <> 2 THEN
        RAISE EXCEPTION 'Migrația 00231 se aplică după 00203 și 00219';
    END IF;
END;
$guard$;

CREATE TABLE private.data_requests (
    number BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    kind TEXT NOT NULL CHECK (kind IN ('ACCEPTANCE_PROOF', 'UNPAID_PAYMENT', 'NOTIFICATION_OBJECTION', 'NOTIFICATION_RESUME')),
    received_on DATE NOT NULL,
    answered_on DATE CHECK (answered_on >= received_on),
    outcome TEXT,
    reason TEXT CHECK (reason IN ('ENROLLMENT_ACTIVE', 'PAID_OR_PARTICIPATED', 'DISPUTE', 'REFUND_OPEN', 'CARD_OPEN',
        'INVOICED', 'NO_UNIQUE_MATCH', 'LEGAL_CLAIM', 'OVERRIDING_GROUND')),
    keep_until DATE,
    approved_by TEXT CHECK (approved_by = 'OWNER'),
    approved_on DATE,
    acceptance_id UUID REFERENCES public.checkout_acceptances(id) ON DELETE SET NULL,
    CONSTRAINT data_requests_kind_outcome_check CHECK (outcome IS NULL OR CASE
        WHEN kind IN ('ACCEPTANCE_PROOF', 'UNPAID_PAYMENT') THEN outcome IN ('ERASED', 'KEPT', 'NOT_IDENTIFIED')
        ELSE outcome IN ('ADMITTED', 'PARTIAL', 'REFUSED', 'NOT_IDENTIFIED') END),
    CONSTRAINT data_requests_answered_check CHECK ((outcome IS NULL) = (answered_on IS NULL)),
    CONSTRAINT data_requests_approved_check CHECK ((approved_by IS NULL) = (approved_on IS NULL)
        AND (outcome IS NULL OR outcome = 'NOT_IDENTIFIED' OR approved_on IS NOT NULL)),
    CONSTRAINT data_requests_explained_check CHECK (
        (reason IS NOT NULL) = (outcome IS NOT NULL AND outcome NOT IN ('ERASED', 'ADMITTED'))),
    CONSTRAINT data_requests_proof_check CHECK (acceptance_id IS NULL OR (kind = 'ACCEPTANCE_PROOF' AND outcome IS NOT NULL))
);
CREATE INDEX data_requests_acceptance_idx ON private.data_requests (acceptance_id) WHERE acceptance_id IS NOT NULL;
ALTER TABLE private.data_requests ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON private.data_requests FROM PUBLIC, anon, authenticated, service_role;

CREATE FUNCTION private.acceptance_retention()
RETURNS INTERVAL
LANGUAGE sql
IMMUTABLE
SET search_path = ''
AS $$ SELECT INTERVAL '3 years' $$;

CREATE FUNCTION private.review_acceptance(p_acceptance UUID, p_known TEXT DEFAULT NULL, p_closed TEXT[] DEFAULT '{}')
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SET search_path = ''
AS $$
DECLARE
    v_today DATE := (now() AT TIME ZONE 'Europe/Bucharest')::DATE;
    v_proof public.checkout_acceptances;
    v_offer TEXT;
    v_end DATE;
    v_found BOOLEAN;
    v_active BOOLEAN;
    v_refund_open BOOLEAN;
    v_open TEXT[];
    v_paid TIMESTAMPTZ;
    v_attended TIMESTAMPTZ;
    v_participated BOOLEAN;
    v_until DATE;
    v_decision TEXT := 'KEEP';
    v_reason TEXT;
BEGIN
    IF p_known IS NOT NULL AND p_known NOT IN ('DISPUTE', 'PARTICIPATION') THEN
        RAISE EXCEPTION 'Motivul cunoscut este DISPUTE, PARTICIPATION sau NULL.';
    END IF;
    SELECT * INTO v_proof FROM public.checkout_acceptances WHERE id = p_acceptance;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Dovada nu există. Nu s-a schimbat nimic.';
    END IF;

    SELECT offer.title, offer.ends INTO v_offer, v_end FROM (
        SELECT name AS title, NULL::DATE AS ends FROM public.courses WHERE v_proof.kind = 'COURSE' AND id = v_proof.entity_id
        UNION ALL SELECT name, activity_date FROM public.activities WHERE v_proof.kind = 'ACTIVITY' AND id = v_proof.entity_id
        UNION ALL SELECT title, period_end FROM public.camps WHERE v_proof.kind = 'CAMP' AND id = v_proof.entity_id
        UNION ALL SELECT title, (coalesce(end_at, start_at) AT TIME ZONE 'Europe/Bucharest')::DATE
            FROM public.competitions WHERE v_proof.kind = 'COMPETITION' AND id = v_proof.entity_id
    ) offer;
    v_found := FOUND;

    SELECT coalesce(bool_or(status <> 'CANCELLED'), false) AND v_found AND (v_end IS NULL OR v_end >= v_today)
        INTO v_active FROM public.enrollments WHERE id = ANY (v_proof.enrollment_ids);

    SELECT coalesce(bool_or(payment.refund_required_at IS NOT NULL OR refund.pending), false),
        array_agg(DISTINCT coalesce(payment.gateway_txn_id, 'paymentId:' || payment.id)) FILTER (
            WHERE payment.release_requested_at IS NOT NULL
               OR (payment.method = 'CARD' AND payment.amount > 0 AND payment.status IN ('PENDING', 'FAILED')
                   AND payment.release_confirmed_at IS NULL
                   AND NOT coalesce(payment.gateway_txn_id, 'paymentId:' || payment.id) = ANY (coalesce(p_closed, '{}')))),
        max(greatest(payment.paid_at, payment.deposit_paid_at, refund.last,
            CASE WHEN payment.status IN ('SUCCEEDED', 'REFUNDED', 'PARTIAL') AND payment.paid_at IS NULL
                OR payment.amount_refunded > 0 OR invoice.present THEN payment.updated_at END))
            FILTER (WHERE payment.amount > 0)
        INTO v_refund_open, v_open, v_paid
        FROM public.payments payment
        CROSS JOIN LATERAL (SELECT coalesce(bool_or(status IN ('pending', 'requires_action')), false) AS pending,
            max(greatest(created_at, updated_at)) FILTER (WHERE status = 'succeeded') AS last
            FROM public.payment_refunds WHERE payment_id = payment.id) refund
        CROSS JOIN LATERAL (SELECT EXISTS (SELECT 1 FROM public.invoices WHERE payment_id = payment.id) AS present) invoice
        WHERE payment.enrollment_id = ANY (v_proof.enrollment_ids);
    SELECT greatest(v_paid, max(coalesce(paid_at, updated_at))) INTO v_paid FROM public.monthly_payments
        WHERE enrollment_id = ANY (v_proof.enrollment_ids) AND amount > 0 AND status IN ('SUCCEEDED', 'REFUNDED', 'PARTIAL');

    SELECT max(attended.at) INTO v_attended FROM public.enrollments enrollment
        CROSS JOIN LATERAL (
            SELECT occurrence.ends_at AS at FROM public.attendance mark
                JOIN public.course_occurrences occurrence ON occurrence.id = mark.occurrence_id
                WHERE enrollment.kind = 'COURSE' AND occurrence.course_id = enrollment.entity_id
                  AND mark.child_id = enrollment.child_id AND mark.status = 'PRESENT'
            UNION ALL SELECT recorded_at FROM public.activity_attendance
                WHERE enrollment.kind = 'ACTIVITY' AND activity_id = enrollment.entity_id
                  AND child_id = enrollment.child_id AND status = 'PRESENT'
            UNION ALL SELECT coalesce(departed_at, arrived_at) FROM public.camp_participation
                WHERE enrollment_id = enrollment.id
            UNION ALL SELECT result.created_at FROM public.competition_podium_results result
                JOIN public.competition_registrations registration ON registration.id = result.registration_id
                WHERE registration.enrollment_id = enrollment.id
        ) attended
        WHERE enrollment.id = ANY (v_proof.enrollment_ids);
    v_participated := v_attended IS NOT NULL OR p_known IS NOT DISTINCT FROM 'PARTICIPATION';
    IF v_paid IS NOT NULL OR v_participated THEN
        v_until := (greatest(v_end::TIMESTAMP, v_paid AT TIME ZONE 'Europe/Bucharest', v_attended AT TIME ZONE 'Europe/Bucharest',
            CASE WHEN num_nonnulls(v_end, v_paid, v_attended) = 0 THEN v_proof.accepted_at AT TIME ZONE 'Europe/Bucharest' END)
            + private.acceptance_retention())::DATE;
    END IF;

    IF (SELECT count(*) FROM public.enrollments WHERE id = ANY (v_proof.enrollment_ids))
        <> (SELECT count(DISTINCT id) FROM unnest(v_proof.enrollment_ids) id) THEN
        v_decision := 'WAIT'; v_reason := 'RECORD_MISSING';
    ELSIF p_known = 'DISPUTE' THEN v_reason := 'DISPUTE';
    ELSIF v_refund_open THEN v_reason := 'REFUND_OPEN';
    ELSIF v_active THEN v_reason := 'ENROLLMENT_ACTIVE';
    ELSIF v_open IS NOT NULL THEN v_decision := 'WAIT'; v_reason := 'CARD_OPEN';
    ELSIF v_until > v_today THEN v_reason := 'PAID_OR_PARTICIPATED';
    ELSE v_decision := 'ERASE';
    END IF;

    RETURN jsonb_build_object('decision', v_decision, 'reason', v_reason,
        'keep_until', CASE WHEN v_reason = 'PAID_OR_PARTICIPATED' THEN v_until END,
        'offer', coalesce(v_offer, 'ofertă ștearsă'), 'accepted_on', (v_proof.accepted_at AT TIME ZONE 'Europe/Bucharest')::DATE,
        'enrollments', cardinality(v_proof.enrollment_ids),
        'open_payments', CASE WHEN v_reason = 'CARD_OPEN' THEN to_jsonb(v_open) END,
        'ask_organizer', v_decision = 'ERASE' AND NOT v_participated AND v_paid IS NULL AND (v_end < v_today OR NOT v_found));
END;
$$;

CREATE FUNCTION private.answer_acceptance_request(
    p_request BIGINT,
    p_acceptance UUID,
    p_approved TEXT DEFAULT NULL,
    p_known TEXT DEFAULT NULL,
    p_closed TEXT[] DEFAULT '{}'
)
RETURNS JSONB
LANGUAGE plpgsql
SET search_path = ''
AS $$
DECLARE
    v_today DATE := (now() AT TIME ZONE 'Europe/Bucharest')::DATE;
    v_request private.data_requests;
    v_proof public.checkout_acceptances;
    v_review JSONB;
BEGIN
    SELECT * INTO v_proof FROM public.checkout_acceptances WHERE id = p_acceptance;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Dovada nu există. Nu s-a schimbat nimic.';
    END IF;
    PERFORM 1 FROM public.profiles WHERE id = v_proof.user_id FOR SHARE;
    PERFORM 1 FROM public.enrollments WHERE id = ANY (v_proof.enrollment_ids) ORDER BY id FOR UPDATE;
    PERFORM 1 FROM public.payments WHERE enrollment_id = ANY (v_proof.enrollment_ids) ORDER BY id FOR UPDATE;
    SELECT * INTO v_request FROM private.data_requests WHERE number = p_request FOR UPDATE;
    IF NOT FOUND OR v_request.kind <> 'ACCEPTANCE_PROOF' OR v_request.outcome IN ('ERASED', 'NOT_IDENTIFIED')
        OR (v_request.outcome = 'KEPT' AND v_request.acceptance_id IS DISTINCT FROM p_acceptance) THEN
        RAISE EXCEPTION 'Cererea % nu este deschisă pentru această dovadă. Nu s-a schimbat nimic.', p_request;
    END IF;

    v_review := private.review_acceptance(p_acceptance, p_known, p_closed) || jsonb_build_object('request', p_request, 'applied', false);
    IF p_approved IS NULL THEN
        RETURN v_review;
    END IF;
    IF v_review ->> 'decision' = 'WAIT' OR p_approved IS DISTINCT FROM v_review ->> 'decision' THEN
        RAISE EXCEPTION 'Decizia de acum este % (%), nu %. Nu s-a schimbat nimic.',
            v_review ->> 'decision', coalesce(v_review ->> 'reason', '-'), p_approved;
    END IF;

    UPDATE private.data_requests SET acceptance_id = p_acceptance, answered_on = coalesce(answered_on, v_today),
            outcome = CASE p_approved WHEN 'ERASE' THEN 'ERASED' ELSE 'KEPT' END, reason = v_review ->> 'reason',
            keep_until = (v_review ->> 'keep_until')::DATE, approved_by = 'OWNER', approved_on = v_today
        WHERE number = p_request;
    IF p_approved = 'ERASE' THEN
        UPDATE private.data_requests SET outcome = 'ERASED', reason = NULL, keep_until = NULL,
                approved_by = 'OWNER', approved_on = v_today
            WHERE acceptance_id = p_acceptance AND number <> p_request;
        DELETE FROM public.checkout_acceptances WHERE id = p_acceptance;
    END IF;
    RETURN v_review || jsonb_build_object('applied', true);
END;
$$;
REVOKE ALL ON FUNCTION private.acceptance_retention(), private.review_acceptance(UUID, TEXT, TEXT[]),
    private.answer_acceptance_request(BIGINT, UUID, TEXT, TEXT, TEXT[]) FROM PUBLIC, anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION public.checkout_acceptances_append_only()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
    IF TG_OP = 'DELETE' THEN
        IF EXISTS (SELECT 1 FROM private.data_requests WHERE acceptance_id = OLD.id AND outcome = 'ERASED') THEN
            RETURN OLD;
        END IF;
    END IF;
    RAISE EXCEPTION 'Jurnalul acceptărilor nu poate fi modificat.'
        USING ERRCODE = '42501', HINT = 'checkout_acceptances_append_only';
END;
$$;
REVOKE ALL ON FUNCTION public.checkout_acceptances_append_only() FROM PUBLIC, anon, authenticated;

-- Offers of a club that is not approved (clubs.approved_at IS NULL: a new
-- club pending approval, or a club whose approval was withdrawn) are no
-- longer public and accept no new enrollment or checkout. Offers of a coach
-- without a club (club_id IS NULL) are unchanged.
--
--   * public.offer_listed() (00116) now also requires an approved club for
--     the public branch. Its other branches stay: COACH, CLUB and ADMIN
--     accounts read every offer (their panels), and a parent keeps reading
--     the offers of their own enrollments (account pages, payments, history).
--     Same signature, SECURITY DEFINER, search_path and grants.
--   * public.enrollment_offer_club_approved(kind, entity_id), service_role
--     only, lets the edge functions answer 409 with code CLUB_NOT_APPROVED
--     before any work (validate/create enrollment, renewals, packages,
--     competition registration, payment intent and Checkout session).
--   * BEFORE INSERT triggers on enrollments and payments refuse a new row for
--     such an offer with SQLSTATE 23514 and DETAIL CLUB_NOT_APPROVED. Every
--     new enrollment and every new payment (enrollment batch, competition
--     registration, course renewal) is inserted by a checkout RPC; existing
--     rows are never updated, cancelled or hidden by this migration.
--
-- Number 00177: 00174 and 00175 are held by open branches and 00176 is
-- reserved for club rejection and approval withdrawal.

CREATE OR REPLACE FUNCTION private.offer_club_approved(p_club_id UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
    SELECT p_club_id IS NULL
        OR EXISTS (
            SELECT 1 FROM public.clubs c
            WHERE c.id = p_club_id AND c.approved_at IS NOT NULL
        )
$$;
REVOKE ALL ON FUNCTION private.offer_club_approved(UUID) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.offer_listed(p_kind TEXT, p_entity_id UUID, p_club_id UUID, p_coach_id UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
    SELECT (public.offer_has_access(p_club_id, p_coach_id) AND private.offer_club_approved(p_club_id))
        OR private.viewer_reads_all_organizers()
        OR EXISTS (
            SELECT 1 FROM private.viewer_enrolled_offers() o
            WHERE o.kind = p_kind AND o.entity_id = p_entity_id
        )
$$;

CREATE OR REPLACE FUNCTION public.enrollment_offer_club_approved(p_kind TEXT, p_entity_id UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
    SELECT COALESCE((
        SELECT private.offer_club_approved(o.club_id)
        FROM (
            SELECT c.club_id FROM public.courses c WHERE p_kind = 'COURSE' AND c.id = p_entity_id
            UNION ALL
            SELECT c.club_id FROM public.camps c WHERE p_kind = 'CAMP' AND c.id = p_entity_id
            UNION ALL
            SELECT a.club_id FROM public.activities a WHERE p_kind = 'ACTIVITY' AND a.id = p_entity_id
            UNION ALL
            SELECT c.club_id FROM public.competitions c WHERE p_kind = 'COMPETITION' AND c.id = p_entity_id
        ) o
        LIMIT 1
    ), true)
$$;
REVOKE ALL ON FUNCTION public.enrollment_offer_club_approved(TEXT, UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.enrollment_offer_club_approved(TEXT, UUID) TO service_role;

CREATE OR REPLACE FUNCTION public.enforce_enrollment_club_approved()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
    IF NOT public.enrollment_offer_club_approved(NEW.kind, NEW.entity_id) THEN
        RAISE EXCEPTION 'Clubul organizator nu este aprobat momentan. Înscrierile sunt oprite.'
            USING ERRCODE = '23514', DETAIL = 'CLUB_NOT_APPROVED';
    END IF;
    RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.enforce_enrollment_club_approved() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS enforce_enrollment_club_approved ON public.enrollments;
CREATE TRIGGER enforce_enrollment_club_approved
    BEFORE INSERT ON public.enrollments
    FOR EACH ROW EXECUTE FUNCTION public.enforce_enrollment_club_approved();

CREATE OR REPLACE FUNCTION public.enforce_payment_club_approved()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_kind TEXT;
    v_entity_id UUID;
BEGIN
    SELECT e.kind, e.entity_id INTO v_kind, v_entity_id
    FROM public.enrollments e WHERE e.id = NEW.enrollment_id;
    IF FOUND AND NOT public.enrollment_offer_club_approved(v_kind, v_entity_id) THEN
        RAISE EXCEPTION 'Clubul organizator nu este aprobat momentan. Înscrierile sunt oprite.'
            USING ERRCODE = '23514', DETAIL = 'CLUB_NOT_APPROVED';
    END IF;
    RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.enforce_payment_club_approved() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS enforce_payment_club_approved ON public.payments;
CREATE TRIGGER enforce_payment_club_approved
    BEFORE INSERT ON public.payments
    FOR EACH ROW EXECUTE FUNCTION public.enforce_payment_club_approved();

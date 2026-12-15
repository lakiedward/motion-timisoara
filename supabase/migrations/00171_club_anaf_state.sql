-- Stored ANAF state for clubs and explicit acting subject for the monthly card total.
-- Spec: docs/superpowers/specs/2026-12-15-club-from-coach-account.md ("Admin hooks",
-- "Edge functions"). 00170 is reserved for the admin audit log; this file does not
-- depend on it.
--
-- 1. clubs.anaf_verified_at / clubs.anaf_checked_name: written only by the server after
--    the ANAF lookup (register-club and create-own-club, service role). NULL means ANAF
--    did not confirm the company (unreachable at creation, or an older club). Like the
--    company_* columns (00035) they get no column SELECT grant: anon and other accounts
--    cannot read them, the owner reads his full row through my_club(), the admin list is
--    extended by the admin pair PR. A guard trigger keeps both columns out of reach of a
--    non-admin client UPDATE or INSERT, like guard_club_approval() (00101).
-- 2. create_own_club (00169, not applied remotely when this was written) is replaced by a
--    version with p_anaf_checked_name: the ANAF company name, or NULL when ANAF was
--    unreachable. anaf_verified_at is set to now() only when the name is given. The old
--    signature is dropped; grants stay service_role only.
-- 3. get_card_payments_month(p_as) takes an optional acting subject ('coach' or 'club').
--    NULL keeps the previous rule (CLUB reads the club account, COACH his own); 'club'
--    for a COACH reads the Stripe account of the club he owns, never one named by the
--    client; 'coach' for a CLUB account is refused.

ALTER TABLE public.clubs
    ADD COLUMN anaf_verified_at TIMESTAMPTZ,
    ADD COLUMN anaf_checked_name TEXT
        CONSTRAINT clubs_anaf_checked_name_length CHECK (length(anaf_checked_name) <= 300);

REVOKE SELECT (anaf_verified_at, anaf_checked_name) ON public.clubs FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.guard_club_anaf_state()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
    IF current_user NOT IN ('authenticated', 'anon') THEN
        RETURN NEW;
    END IF;
    IF current_user = 'authenticated' AND (SELECT public.get_my_role()) = 'ADMIN' THEN
        RETURN NEW;
    END IF;

    IF TG_OP = 'INSERT' THEN
        NEW.anaf_verified_at := NULL;
        NEW.anaf_checked_name := NULL;
    ELSIF NEW.anaf_verified_at IS DISTINCT FROM OLD.anaf_verified_at
       OR NEW.anaf_checked_name IS DISTINCT FROM OLD.anaf_checked_name THEN
        RAISE EXCEPTION 'Verificarea ANAF a clubului o înregistrează doar platforma'
            USING ERRCODE = '42501';
    END IF;
    RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.guard_club_anaf_state() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS clubs_anaf_state_guard ON public.clubs;
CREATE TRIGGER clubs_anaf_state_guard
    BEFORE INSERT OR UPDATE ON public.clubs
    FOR EACH ROW EXECUTE FUNCTION public.guard_club_anaf_state();

DROP FUNCTION IF EXISTS public.create_own_club(
    UUID, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, UUID[]
);

CREATE FUNCTION public.create_own_club(
    p_user_id UUID,
    p_name TEXT,
    p_city TEXT,
    p_phone TEXT,
    p_email TEXT,
    p_company_cui TEXT,
    p_company_name TEXT,
    p_company_address TEXT,
    p_company_reg_number TEXT,
    p_anaf_checked_name TEXT,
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
    v_anaf_name TEXT := nullif(btrim(p_anaf_checked_name), '');
BEGIN
    IF p_user_id IS NULL OR p_name IS NULL OR length(btrim(p_name)) < 2
        OR length(btrim(p_name)) > 200
        OR p_company_cui IS NULL OR length(btrim(p_company_cui)) NOT BETWEEN 1 AND 20
        OR length(p_city) > 120 OR length(p_phone) > 50 OR length(p_email) > 320
        OR length(p_company_name) > 300 OR length(p_company_address) > 500
        OR length(p_company_reg_number) > 50 OR length(v_anaf_name) > 300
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
            company_cui, company_name, company_address, company_reg_number,
            anaf_verified_at, anaf_checked_name
        ) VALUES (
            p_user_id, v_club_name, nullif(btrim(p_city), ''), nullif(btrim(p_phone), ''),
            nullif(btrim(p_email), ''), btrim(p_company_cui), nullif(btrim(p_company_name), ''),
            nullif(btrim(p_company_address), ''), nullif(btrim(p_company_reg_number), ''),
            CASE WHEN v_anaf_name IS NOT NULL THEN now() END, v_anaf_name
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
    UUID, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, UUID[]
) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.create_own_club(
    UUID, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, UUID[]
) TO service_role;

DROP FUNCTION IF EXISTS public.get_card_payments_month();

CREATE FUNCTION public.get_card_payments_month(p_as TEXT DEFAULT NULL)
RETURNS TABLE(month_start DATE, collected BIGINT, stripe_fee BIGINT, net BIGINT,
    payment_count INTEGER, unsettled_count INTEGER)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_uid UUID := (SELECT auth.uid());
    v_role TEXT;
    v_subject TEXT;
    v_account TEXT;
    v_month DATE := date_trunc('month', now() AT TIME ZONE 'Europe/Bucharest')::DATE;
BEGIN
    SELECT p.role INTO v_role FROM public.profiles p
    WHERE p.id = v_uid AND p.enabled AND p.deleted_at IS NULL;
    IF v_uid IS NULL OR v_role IS NULL OR v_role NOT IN ('COACH', 'CLUB') THEN
        RAISE EXCEPTION 'Nu ai acces la plățile online'
            USING ERRCODE = '42501';
    END IF;
    IF p_as IS NOT NULL AND p_as NOT IN ('coach', 'club') THEN
        RAISE EXCEPTION 'INVALID_REQUEST' USING ERRCODE = '22023';
    END IF;
    IF v_role = 'CLUB' AND p_as = 'coach' THEN
        RAISE EXCEPTION 'Un cont de club nu poate lucra ca antrenor'
            USING ERRCODE = '42501';
    END IF;

    v_subject := coalesce(p_as, CASE WHEN v_role = 'CLUB' THEN 'club' ELSE 'coach' END);
    IF v_subject = 'coach' THEN
        SELECT cp.stripe_account_id INTO v_account
        FROM public.coach_profiles cp WHERE cp.user_id = v_uid;
    ELSE
        IF v_role = 'COACH' AND NOT EXISTS (
            SELECT 1 FROM public.clubs c WHERE c.owner_user_id = v_uid
        ) THEN
            RAISE EXCEPTION 'Contul tău nu deține un club'
                USING ERRCODE = '42501';
        END IF;
        SELECT c.stripe_account_id INTO v_account
        FROM public.clubs c WHERE c.owner_user_id = v_uid;
    END IF;

    RETURN QUERY
    SELECT v_month,
        COALESCE(SUM(payment.amount), 0)::BIGINT,
        COALESCE(SUM(payment.platform_fee_amount), 0)::BIGINT,
        COALESCE(SUM(payment.coach_payout_amount), 0)::BIGINT,
        COUNT(payment.id)::INTEGER,
        COUNT(payment.id) FILTER (WHERE payment.stripe_fee_amount IS NULL)::INTEGER
    FROM public.payments payment
    WHERE v_account IS NOT NULL
      AND payment.stripe_destination_account = v_account
      AND payment.method = 'CARD'
      AND payment.status = 'SUCCEEDED'
      AND payment.paid_at >= (v_month::TIMESTAMP AT TIME ZONE 'Europe/Bucharest');
END;
$$;

REVOKE ALL ON FUNCTION public.get_card_payments_month(TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_card_payments_month(TEXT) TO authenticated;

NOTIFY pgrst, 'reload schema';

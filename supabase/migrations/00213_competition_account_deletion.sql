DO $guard$
BEGIN
    IF (
        SELECT count(*) FROM pg_proc p
        JOIN (VALUES
            ('guard_competition_registration', 'e997c0a4654ca6eb3b28c2eee1820c7e'),
            ('guard_enrollment_price_snapshot', 'e4cf338d6f7a5e1d5515c7a1a756214c'),
            ('valid_competition_price_snapshot', '5092af56ce1bbfcd308046b7c74e368a')
        ) known(name, body) ON known.name = p.proname
            AND known.body = md5(regexp_replace(p.prosrc, '\s+', ' ', 'g'))
        WHERE p.pronamespace = 'public'::regnamespace
    ) <> 3 THEN
        RAISE EXCEPTION 'Funcțiile de înscriere diferă de cele verificate; revizuiește migrația 00213';
    END IF;
END;
$guard$;

ALTER TABLE public.competition_registrations
    DROP CONSTRAINT competition_registrations_adult_birth_ck,
    ADD CONSTRAINT competition_registrations_adult_birth_ck
        CHECK (adult_profile_id IS NOT NULL OR adult_birth_date IS NULL);

CREATE OR REPLACE FUNCTION public.guard_competition_registration()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = ''
AS $$
DECLARE
    enrollment public.enrollments;
BEGIN
    IF TG_OP = 'UPDATE' THEN
        IF OLD.adult_profile_id IS NOT NULL AND NEW.adult_birth_date IS NULL
            AND to_jsonb(NEW) - 'adult_birth_date' = to_jsonb(OLD) - 'adult_birth_date' THEN
            RETURN NEW;
        END IF;
        RAISE EXCEPTION 'Accepted competition registration cannot be changed'
            USING ERRCODE = '23514';
    END IF;

    SELECT * INTO enrollment FROM public.enrollments WHERE id = NEW.enrollment_id;
    IF NOT FOUND OR enrollment.kind IS DISTINCT FROM 'COMPETITION'
        OR enrollment.entity_id IS DISTINCT FROM NEW.competition_id
        OR (enrollment.child_id IS NULL AND enrollment.adult_profile_id IS NULL)
        OR (enrollment.child_id IS NOT NULL AND NEW.adult_profile_id IS NOT NULL)
        OR (enrollment.adult_profile_id IS NOT NULL AND (
            enrollment.adult_profile_id IS DISTINCT FROM NEW.adult_profile_id
            OR NEW.adult_birth_date IS NULL
            OR NEW.age_at_registration IS DISTINCT FROM public.varsta_la_data(
                NEW.adult_birth_date, (NEW.registered_at AT TIME ZONE 'Europe/Bucharest')::DATE
            )
            OR NEW.age_at_registration < 18
        )) THEN
        RAISE EXCEPTION 'Competition registration does not match its enrollment'
            USING ERRCODE = '23514';
    END IF;
    RETURN NEW;
END;
$$;

CREATE FUNCTION private.require_deleted_competition_account()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
    IF EXISTS (
        SELECT 1 FROM public.profiles
        WHERE id = OLD.adult_profile_id AND deleted_at IS NULL
    ) THEN
        RAISE EXCEPTION 'Accepted competition registration cannot be changed'
            USING ERRCODE = '23514';
    END IF;
    RETURN NULL;
END;
$$;
REVOKE ALL ON FUNCTION private.require_deleted_competition_account() FROM PUBLIC, anon, authenticated;

CREATE CONSTRAINT TRIGGER competition_registrations_deleted_account
    AFTER UPDATE ON public.competition_registrations
    DEFERRABLE INITIALLY DEFERRED
    FOR EACH ROW EXECUTE FUNCTION private.require_deleted_competition_account();

CREATE OR REPLACE FUNCTION public.valid_competition_price_snapshot(
    p_snapshot JSONB,
    p_amount BIGINT,
    p_currency TEXT
)
RETURNS BOOLEAN
LANGUAGE plpgsql
IMMUTABLE
SET search_path = ''
AS $$
DECLARE
    competition_id UUID;
    participant_id UUID;
    adult_birth_date DATE;
    has_child BOOLEAN;
    has_adult BOOLEAN;
    category_id UUID;
    route_id UUID;
    gpx_storage_path TEXT;
    price_bani BIGINT;
BEGIN
    IF p_snapshot IS NULL
        OR jsonb_typeof(p_snapshot) IS DISTINCT FROM 'object'
        OR NOT p_snapshot ?& ARRAY[
            'schemaVersion', 'kind', 'entityId', 'categoryId',
            'routeId', 'gpxStoragePath', 'sourceUnitAmount', 'sourceCurrency', 'quantity',
            'eurRonRateMicros', 'amount', 'currency', 'priceVersion'
        ]
        OR p_snapshot->'schemaVersion' IS DISTINCT FROM '2'::JSONB
        OR p_snapshot->>'kind' IS DISTINCT FROM 'COMPETITION'
        OR p_snapshot->>'sourceCurrency' IS DISTINCT FROM 'RON'
        OR p_snapshot->>'currency' IS DISTINCT FROM 'RON'
        OR p_currency IS DISTINCT FROM 'RON'
        OR p_snapshot->'quantity' IS DISTINCT FROM '1'::JSONB
        OR p_snapshot->'eurRonRateMicros' IS DISTINCT FROM 'null'::JSONB
        OR jsonb_typeof(p_snapshot->'sourceUnitAmount') IS DISTINCT FROM 'number'
        OR jsonb_typeof(p_snapshot->'amount') IS DISTINCT FROM 'number'
        OR (p_snapshot->>'entityId' ~ '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$') IS DISTINCT FROM TRUE
        OR (p_snapshot->>'categoryId' ~ '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$') IS DISTINCT FROM TRUE
        OR (p_snapshot->>'routeId' ~ '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$') IS DISTINCT FROM TRUE
        OR COALESCE(jsonb_typeof(p_snapshot->'gpxStoragePath'), 'missing') NOT IN ('string', 'null')
        OR (jsonb_typeof(p_snapshot->'gpxStoragePath') = 'string'
            AND (p_snapshot->>'gpxStoragePath' ~ '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}/routes/[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}/[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}\.gpx$') IS DISTINCT FROM TRUE)
        OR (p_snapshot->>'priceVersion' ~ '^[0-9a-f]{64}$') IS DISTINCT FROM TRUE
    THEN
        RETURN FALSE;
    END IF;

    has_child := p_snapshot->>'childId' IS NOT NULL;
    has_adult := p_snapshot ? 'adultProfileId';
    IF has_child = has_adult
        OR (has_child AND p_snapshot ? 'adultBirthDate')
        OR (has_child AND (p_snapshot->>'childId' ~ '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$') IS DISTINCT FROM TRUE)
        OR (has_adult AND p_snapshot->'childId' IS DISTINCT FROM 'null'::JSONB)
        OR (has_adult AND (p_snapshot->>'adultProfileId' ~ '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$') IS DISTINCT FROM TRUE)
        OR (p_snapshot ? 'adultBirthDate' AND (p_snapshot->>'adultBirthDate' ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$') IS DISTINCT FROM TRUE)
    THEN
        RETURN FALSE;
    END IF;

    competition_id := (p_snapshot->>'entityId')::UUID;
    participant_id := COALESCE(p_snapshot->>'childId', p_snapshot->>'adultProfileId')::UUID;
    IF p_snapshot ? 'adultBirthDate' THEN
        adult_birth_date := (p_snapshot->>'adultBirthDate')::DATE;
        IF pg_catalog.to_char(adult_birth_date, 'YYYY-MM-DD') IS DISTINCT FROM p_snapshot->>'adultBirthDate' THEN
            RETURN FALSE;
        END IF;
    END IF;
    category_id := (p_snapshot->>'categoryId')::UUID;
    route_id := (p_snapshot->>'routeId')::UUID;
    gpx_storage_path := p_snapshot->>'gpxStoragePath';
    price_bani := (p_snapshot->>'sourceUnitAmount')::BIGINT;

    RETURN price_bani BETWEEN 0 AND 99999999
        AND price_bani = p_amount
        AND p_snapshot->'sourceUnitAmount' IS NOT DISTINCT FROM to_jsonb(price_bani)
        AND p_snapshot->'amount' IS NOT DISTINCT FROM to_jsonb(price_bani)
        AND p_snapshot->>'priceVersion' = CASE WHEN p_snapshot ? 'adultBirthDate' THEN
            public.competition_price_version(
                competition_id, participant_id, adult_birth_date,
                category_id, route_id, gpx_storage_path, price_bani
            )
        ELSE
            public.competition_price_version(
                competition_id, participant_id, category_id,
                route_id, gpx_storage_path, price_bani
            )
        END;
EXCEPTION WHEN invalid_text_representation OR invalid_datetime_format
    OR datetime_field_overflow OR numeric_value_out_of_range THEN
    RETURN FALSE;
END;
$$;

CREATE FUNCTION private.erased_competition_snapshot(p_snapshot JSONB)
RETURNS JSONB
LANGUAGE sql
IMMUTABLE
SET search_path = ''
AS $$
    SELECT (p_snapshot - 'adultBirthDate') || jsonb_build_object(
        'priceVersion', public.competition_price_version(
            (p_snapshot->>'entityId')::UUID, (p_snapshot->>'adultProfileId')::UUID,
            (p_snapshot->>'categoryId')::UUID, (p_snapshot->>'routeId')::UUID,
            p_snapshot->>'gpxStoragePath', (p_snapshot->>'sourceUnitAmount')::BIGINT
        )
    )
$$;
REVOKE ALL ON FUNCTION private.erased_competition_snapshot(JSONB) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.guard_enrollment_price_snapshot()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = ''
AS $$
DECLARE
    v_enrollment public.enrollments;
    v_child_ok BOOLEAN;
    v_adult_ok BOOLEAN;
BEGIN
    IF TG_OP = 'UPDATE' AND current_user IN ('postgres', 'supabase_admin')
        AND OLD.pricing_snapshot ? 'adultBirthDate'
        AND NEW.pricing_snapshot IS DISTINCT FROM OLD.pricing_snapshot THEN
        IF NEW.pricing_snapshot = private.erased_competition_snapshot(OLD.pricing_snapshot)
            AND to_jsonb(NEW) - 'pricing_snapshot' = to_jsonb(OLD) - 'pricing_snapshot'
            AND EXISTS (
                SELECT 1 FROM public.profiles
                WHERE id = (OLD.pricing_snapshot->>'adultProfileId')::UUID AND deleted_at IS NOT NULL
            )
        THEN RETURN NEW; END IF;
    END IF;
    IF TG_OP = 'UPDATE' AND OLD.pricing_snapshot IS NOT NULL THEN
        IF NEW.pricing_snapshot IS DISTINCT FROM OLD.pricing_snapshot
            OR NEW.amount IS DISTINCT FROM OLD.amount
            OR NEW.currency IS DISTINCT FROM OLD.currency
            OR NEW.enrollment_id IS DISTINCT FROM OLD.enrollment_id
        THEN RAISE EXCEPTION 'Accepted payment pricing is immutable' USING ERRCODE = '23514'; END IF;
        RETURN NEW;
    END IF;
    IF NEW.pricing_snapshot IS NULL THEN RETURN NEW; END IF;
    IF current_user NOT IN ('service_role', 'postgres', 'supabase_admin') THEN
        RAISE EXCEPTION 'Only the enrollment backend can accept a price snapshot' USING ERRCODE = '42501';
    END IF;
    IF TG_OP = 'UPDATE' AND (OLD.gateway_txn_id IS NOT NULL OR OLD.status NOT IN ('PENDING','FAILED','CANCELLED')) THEN
        RAISE EXCEPTION 'A processed or gateway payment cannot be repriced' USING ERRCODE = '23514';
    END IF;
    SELECT * INTO v_enrollment FROM public.enrollments WHERE id = NEW.enrollment_id;
    v_child_ok := v_enrollment.child_id IS NOT NULL
        AND NEW.pricing_snapshot->>'childId' IS NOT DISTINCT FROM v_enrollment.child_id::TEXT;
    v_adult_ok := v_enrollment.adult_profile_id IS NOT NULL
        AND NEW.pricing_snapshot->>'adultProfileId' IS NOT DISTINCT FROM v_enrollment.adult_profile_id::TEXT
        AND NEW.pricing_snapshot->>'childId' IS NULL;
    IF NOT FOUND OR NEW.pricing_snapshot->>'kind' IS DISTINCT FROM v_enrollment.kind
        OR NEW.pricing_snapshot->>'entityId' IS DISTINCT FROM v_enrollment.entity_id::TEXT
        OR (v_enrollment.kind = 'COMPETITION' AND v_enrollment.adult_profile_id IS NOT NULL
            AND NOT NEW.pricing_snapshot ? 'adultBirthDate')
        OR (v_child_ok IS DISTINCT FROM true AND v_adult_ok IS DISTINCT FROM true)
    THEN RAISE EXCEPTION 'Price snapshot does not match the enrollment' USING ERRCODE = '23514'; END IF;
    RETURN NEW;
END
$$;

CREATE FUNCTION private.erase_competition_birth_date()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
    UPDATE public.payments payment
    SET pricing_snapshot = private.erased_competition_snapshot(payment.pricing_snapshot)
    FROM public.enrollments enrollment
    WHERE enrollment.id = payment.enrollment_id
      AND enrollment.kind = 'COMPETITION'
      AND enrollment.adult_profile_id = NEW.id
      AND payment.pricing_snapshot ? 'adultBirthDate';
    RETURN NULL;
END;
$$;
REVOKE ALL ON FUNCTION private.erase_competition_birth_date() FROM PUBLIC, anon, authenticated;

CREATE TRIGGER profiles_erase_competition_birth_date
    AFTER UPDATE OF deleted_at ON public.profiles
    FOR EACH ROW
    WHEN (OLD.deleted_at IS NULL AND NEW.deleted_at IS NOT NULL)
    EXECUTE FUNCTION private.erase_competition_birth_date();

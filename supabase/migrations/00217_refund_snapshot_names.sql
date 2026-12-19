CREATE FUNCTION private.refund_snapshot_names()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_account UUID;
    v_billing TEXT;
BEGIN
    IF NEW.payment_id IS NULL THEN
        IF TG_OP = 'UPDATE' AND OLD.payment_id IS NOT NULL THEN
            NEW.payer_snapshot := NULL;
        END IF;
        RETURN NEW;
    END IF;

    NEW.description_snapshot := split_part(NEW.description_snapshot, ' · ', 1);
    IF TG_OP = 'INSERT' THEN
        SELECT coalesce(child.parent_id, enrollment.adult_profile_id), payment.billing_name
            INTO v_account, v_billing
            FROM public.payments payment
            JOIN public.enrollments enrollment ON enrollment.id = payment.enrollment_id
            LEFT JOIN public.children child ON child.id = enrollment.child_id
            WHERE payment.id = NEW.payment_id;
        PERFORM 1 FROM public.profiles WHERE id = v_account FOR KEY SHARE;
        IF EXISTS (SELECT 1 FROM public.profiles WHERE id = v_account AND deleted_at IS NOT NULL) THEN
            NEW.payer_snapshot := left(v_billing, 200);
        END IF;
    END IF;
    RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION private.refund_snapshot_names() FROM PUBLIC, anon, authenticated;

CREATE TRIGGER payment_refunds_snapshot_names
    BEFORE INSERT OR UPDATE OF payment_id, description_snapshot ON public.payment_refunds
    FOR EACH ROW EXECUTE FUNCTION private.refund_snapshot_names();

CREATE FUNCTION private.clear_deleted_account_refund_names()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
    UPDATE public.payment_refunds refund SET payer_snapshot = left(payment.billing_name, 200)
        FROM public.payments payment
        JOIN public.enrollments enrollment ON enrollment.id = payment.enrollment_id
        LEFT JOIN public.children child ON child.id = enrollment.child_id
        WHERE refund.payment_id = payment.id
          AND NEW.id IN (child.parent_id, enrollment.adult_profile_id);
    UPDATE public.payment_refunds SET admin_name = NULL WHERE admin_user_id = NEW.id AND admin_name IS NOT NULL;
    RETURN NULL;
END;
$$;
REVOKE ALL ON FUNCTION private.clear_deleted_account_refund_names() FROM PUBLIC, anon, authenticated;

CREATE TRIGGER profiles_clear_refund_names
    AFTER UPDATE OF deleted_at ON public.profiles
    FOR EACH ROW WHEN (OLD.deleted_at IS NULL AND NEW.deleted_at IS NOT NULL)
    EXECUTE FUNCTION private.clear_deleted_account_refund_names();

UPDATE public.payment_refunds SET description_snapshot = split_part(description_snapshot, ' · ', 1)
    WHERE payment_id IS NOT NULL AND description_snapshot LIKE '% · %';
UPDATE public.payment_refunds SET
        description_snapshot = split_part(description_snapshot, ' · ', 1),
        payer_snapshot = NULL
    WHERE payment_id IS NULL
      AND split_part(description_snapshot, ' · ', 1) IN ('COURSE', 'ACTIVITY', 'CAMP', 'COMPETITION');
UPDATE public.payment_refunds refund SET payer_snapshot = left(payment.billing_name, 200)
    FROM public.payments payment
    JOIN public.enrollments enrollment ON enrollment.id = payment.enrollment_id
    LEFT JOIN public.children child ON child.id = enrollment.child_id
    JOIN public.profiles account ON account.id = coalesce(child.parent_id, enrollment.adult_profile_id)
    WHERE refund.payment_id = payment.id AND account.deleted_at IS NOT NULL;
UPDATE public.payment_refunds refund SET admin_name = NULL
    FROM public.profiles account
    WHERE refund.admin_user_id = account.id AND account.deleted_at IS NOT NULL;

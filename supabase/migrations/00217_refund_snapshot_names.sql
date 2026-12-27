CREATE FUNCTION private.refund_snapshot_names()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
    IF NEW.payment_id IS NOT NULL OR (TG_OP = 'UPDATE' AND OLD.payment_id IS NOT NULL) THEN
        NEW.payer_snapshot := NULL;
        NEW.description_snapshot := split_part(NEW.description_snapshot, ' · ', 1);
    END IF;
    IF NEW.admin_user_id IS NULL THEN
        NEW.admin_name := NULL;
    END IF;
    RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION private.refund_snapshot_names() FROM PUBLIC, anon, authenticated;

CREATE TRIGGER payment_refunds_snapshot_names
    BEFORE INSERT OR UPDATE OF payment_id, payer_snapshot, description_snapshot, admin_user_id, admin_name
    ON public.payment_refunds
    FOR EACH ROW EXECUTE FUNCTION private.refund_snapshot_names();

CREATE FUNCTION private.clear_deleted_admin_refund_name()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
    UPDATE public.payment_refunds SET admin_name = NULL WHERE admin_user_id = NEW.id AND admin_name IS NOT NULL;
    RETURN NULL;
END;
$$;
REVOKE ALL ON FUNCTION private.clear_deleted_admin_refund_name() FROM PUBLIC, anon, authenticated;

CREATE TRIGGER profiles_clear_refund_names
    AFTER UPDATE OF deleted_at ON public.profiles
    FOR EACH ROW WHEN (OLD.deleted_at IS NULL AND NEW.deleted_at IS NOT NULL)
    EXECUTE FUNCTION private.clear_deleted_admin_refund_name();

UPDATE public.payment_refunds SET
        description_snapshot = split_part(description_snapshot, ' · ', 1),
        payer_snapshot = NULL
    WHERE payment_id IS NOT NULL
       OR split_part(description_snapshot, ' · ', 1) IN ('COURSE', 'ACTIVITY', 'CAMP', 'COMPETITION');
UPDATE public.payment_refunds refund SET admin_name = NULL
    WHERE admin_name IS NOT NULL AND (admin_user_id IS NULL OR EXISTS (
        SELECT 1 FROM public.profiles account WHERE account.id = refund.admin_user_id AND account.deleted_at IS NOT NULL));

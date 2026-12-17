-- No backfill: updated_at cannot establish when pre-existing cancellations occurred.
ALTER TABLE public.subscriptions ADD COLUMN cancellation_recorded_at timestamptz;

CREATE FUNCTION private.record_subscription_cancellation() RETURNS trigger
LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
  IF NEW.status <> 'canceled' AND NOT NEW.cancel_at_period_end THEN
    NEW.cancellation_recorded_at := NULL;
  ELSIF TG_OP = 'INSERT' OR (OLD.status <> 'canceled' AND NOT OLD.cancel_at_period_end) THEN
    NEW.cancellation_recorded_at := statement_timestamp();
  ELSE
    NEW.cancellation_recorded_at := OLD.cancellation_recorded_at;
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION private.record_subscription_cancellation() FROM PUBLIC, anon, authenticated;
CREATE TRIGGER record_subscription_cancellation BEFORE INSERT OR UPDATE ON public.subscriptions
FOR EACH ROW EXECUTE FUNCTION private.record_subscription_cancellation();

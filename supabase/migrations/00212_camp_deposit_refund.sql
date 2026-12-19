CREATE OR REPLACE FUNCTION private.freeze_camp_deposit() RETURNS trigger LANGUAGE plpgsql SET search_path='' AS $$
DECLARE
  c public.camps;
  returned bigint;
  recorded boolean;
BEGIN
  IF TG_OP='UPDATE' THEN
    IF OLD.deposit_amount=0 AND NEW.deposit_amount=0 THEN RETURN NEW; END IF;
    recorded := NEW.status=OLD.status AND NEW.amount_refunded=OLD.amount_refunded;
    IF NOT recorded AND OLD.status IN ('SUCCEEDED','PARTIAL','REFUNDED') THEN
      SELECT coalesce(sum(amount),0) INTO returned FROM public.payment_refunds
        WHERE payment_id=OLD.id AND status='succeeded';
      recorded := NEW.amount_refunded=LEAST(returned,OLD.amount) AND NEW.status=CASE
        WHEN returned>=OLD.amount THEN 'REFUNDED' WHEN returned>0 THEN 'PARTIAL' ELSE 'SUCCEEDED' END;
    END IF;
    IF NEW.deposit_amount IS DISTINCT FROM OLD.deposit_amount OR
      NEW.enrollment_id<>OLD.enrollment_id OR NEW.amount<>OLD.amount OR
      NEW.pricing_snapshot IS DISTINCT FROM OLD.pricing_snapshot OR
      (OLD.deposit_paid_at IS NOT NULL AND NEW.deposit_paid_at IS DISTINCT FROM OLD.deposit_paid_at) OR
      (current_user NOT IN ('postgres','supabase_admin') AND
        (NEW.deposit_paid_at IS DISTINCT FROM OLD.deposit_paid_at OR NEW.paid_at IS DISTINCT FROM OLD.paid_at
          OR recorded IS NOT TRUE))
    THEN RAISE EXCEPTION 'Plată în două tranșe protejată.' USING ERRCODE='23514'; END IF;
    RETURN NEW;
  END IF;
  NEW.deposit_amount := 0;
  NEW.deposit_paid_at := NULL;
  SELECT t.* INTO c FROM public.enrollments e JOIN public.camps t ON t.id=e.entity_id
    WHERE e.id=NEW.enrollment_id AND e.kind='CAMP' FOR SHARE OF t;
  IF FOUND AND c.deposit_mode<>'OFF' AND NEW.amount>0 THEN
    IF NEW.method<>'CASH' OR NEW.status<>'PENDING' OR NEW.pricing_snapshot IS NULL THEN
      RAISE EXCEPTION 'Avansul se confirmă manual.' USING ERRCODE='23514';
    END IF;
    NEW.deposit_amount := private.camp_deposit(c,(NEW.pricing_snapshot->>'sourceUnitAmount')::bigint);
    IF NEW.deposit_amount<=0 THEN RAISE EXCEPTION 'Tarif invalid.' USING ERRCODE='23514'; END IF;
  END IF;
  RETURN NEW;
END $$;

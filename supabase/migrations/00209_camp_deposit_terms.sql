-- Optional display text. No deadlines, cancellation or refunds are executed.
ALTER TABLE public.camps ADD COLUMN deposit_terms jsonb NOT NULL DEFAULT '{}',
  ADD COLUMN deposit_terms_version text;
ALTER TABLE public.payments ADD COLUMN deposit_terms jsonb,
  ADD COLUMN deposit_terms_version text;

CREATE FUNCTION private.version_deposit_terms() RETURNS trigger LANGUAGE plpgsql SET search_path='' AS $$
BEGIN
  IF jsonb_typeof(NEW.deposit_terms) IS DISTINCT FROM 'object' THEN
    RAISE EXCEPTION 'Condiții invalide.' USING ERRCODE='23514';
  END IF;
  IF EXISTS (SELECT FROM jsonb_each(NEW.deposit_terms)
    WHERE key NOT IN ('depositDue','balanceDue','nonpayment','cancellation','refund')
      OR jsonb_typeof(value)<>'string' OR char_length(value#>>'{}')>2000 OR value#>>'{}' !~ '[^[:space:]]') THEN
    RAISE EXCEPTION 'Verifică textele pentru avans.' USING ERRCODE='23514';
  END IF;
  NEW.deposit_terms_version:=CASE WHEN NEW.deposit_mode<>'OFF' AND NEW.deposit_terms<>'{}'::jsonb
    THEN encode(sha256(convert_to(NEW.deposit_terms::text,'UTF8')),'hex') END;
  RETURN NEW;
END $$;
CREATE TRIGGER version_deposit_terms BEFORE INSERT OR UPDATE ON public.camps
FOR EACH ROW EXECUTE FUNCTION private.version_deposit_terms();

-- Runs after freeze_camp_deposit, under the same row lock.
CREATE FUNCTION private.snapshot_deposit_terms() RETURNS trigger LANGUAGE plpgsql SET search_path='' AS $$
BEGIN
  IF TG_OP='UPDATE' THEN
    IF NEW.deposit_terms IS DISTINCT FROM OLD.deposit_terms OR NEW.deposit_terms_version IS DISTINCT FROM OLD.deposit_terms_version THEN
      RAISE EXCEPTION 'Condițiile înscrierii nu se pot modifica.' USING ERRCODE='23514';
    END IF;
    RETURN NEW;
  END IF;
  NEW.deposit_terms:=NULL;
  NEW.deposit_terms_version:=NULL;
  IF NEW.deposit_amount>0 THEN
    SELECT c.deposit_terms,c.deposit_terms_version INTO STRICT NEW.deposit_terms,NEW.deposit_terms_version
    FROM public.camps c JOIN public.enrollments e ON e.entity_id=c.id AND e.kind='CAMP' WHERE e.id=NEW.enrollment_id;
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER snapshot_deposit_terms BEFORE INSERT OR UPDATE ON public.payments
FOR EACH ROW EXECUTE FUNCTION private.snapshot_deposit_terms();

DO $patch$
DECLARE f text;
BEGIN
  SELECT pg_get_functiondef(oid) INTO STRICT f FROM pg_proc WHERE pronamespace='public'::regnamespace
    AND proname='save_camp_offer' AND position('ELSE camps.deposit_mode END' in prosrc)>0;
  EXECUTE replace(f,'allow_cash = v_fields.allow_cash,',$code$allow_cash = v_fields.allow_cash,
        deposit_terms = CASE WHEN p_metadata ? 'deposit_terms' THEN v_fields.deposit_terms ELSE camps.deposit_terms END,$code$);

  SELECT pg_get_functiondef(oid) INTO STRICT f FROM pg_proc WHERE pronamespace='public'::regnamespace
    AND proname='save_enrollment_batch' AND position('coalesce(v_quote->>''depositMode''' in prosrc)>0;
  EXECUTE replace(f,$old$(coalesce(v_quote->>'depositMode'$old$,$code$((v_quote->>'depositTermsVersion') IS DISTINCT FROM (v_offer->>'deposit_terms_version')
            OR coalesce(v_quote->>'depositMode'$code$);
END $patch$;

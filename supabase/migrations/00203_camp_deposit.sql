ALTER TABLE public.camps
  ADD COLUMN deposit_mode text NOT NULL DEFAULT 'OFF',
  ADD COLUMN deposit_value bigint NOT NULL DEFAULT 0,
  ADD CONSTRAINT camp_deposit_terms CHECK (
    (deposit_mode='OFF' AND deposit_value=0) OR
    (allow_cash IS TRUE AND ((deposit_mode='FIXED' AND deposit_value>0)
      OR (deposit_mode='PERCENT' AND deposit_value BETWEEN 1 AND 99))));

ALTER TABLE public.payments
  ADD COLUMN deposit_amount bigint NOT NULL DEFAULT 0,
  ADD COLUMN deposit_paid_at timestamptz,
  ADD CONSTRAINT camp_installments CHECK (
    (deposit_amount=0 AND deposit_paid_at IS NULL) OR
    (deposit_amount>0 AND deposit_amount<amount AND method='CASH' AND currency='RON'
     AND gateway_txn_id IS NULL AND pricing_snapshot IS NOT NULL
     AND (status IN ('PENDING','FAILED') OR deposit_paid_at IS NOT NULL)));

CREATE FUNCTION private.camp_deposit(c public.camps, tariff bigint)
RETURNS bigint LANGUAGE plpgsql IMMUTABLE SET search_path='' AS $$
DECLARE
  part numeric;
  rate numeric := CASE WHEN c.currency='EUR' THEN c.eur_ron_rate_micros/1000000::numeric ELSE 1 END;
BEGIN
  IF c.deposit_mode='OFF' OR tariff=0 THEN RETURN 0; END IF;
  part := CASE WHEN c.deposit_mode='FIXED' THEN c.deposit_value
               ELSE round(tariff::numeric*c.deposit_value/100) END;
  IF part IS NULL OR rate IS NULL OR part<=0 OR part>=tariff
     OR round(part*rate)<=0 OR round(part*rate)>=round(tariff*rate) THEN
    RAISE EXCEPTION 'Avansul trebuie să fie pozitiv și mai mic decât fiecare tarif cu plată.' USING ERRCODE='23514';
  END IF;
  RETURN round(part*rate);
END $$;

CREATE FUNCTION private.validate_camp_deposit() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE
  c public.camps;
  tariff bigint;
  payable boolean := false;
BEGIN
  SELECT * INTO c FROM public.camps WHERE id=CASE WHEN TG_TABLE_NAME='camps'
    THEN (to_jsonb(NEW)->>'id')::uuid ELSE (to_jsonb(COALESCE(NEW,OLD))->>'camp_id')::uuid END FOR UPDATE;
  IF NOT FOUND OR c.deposit_mode='OFF' THEN RETURN NULL; END IF;
  FOR tariff IN SELECT c.price WHERE c.pricing_mode='single'
    UNION ALL SELECT amount FROM public.camp_age_prices WHERE camp_id=c.id AND c.pricing_mode='by_age'
    UNION ALL SELECT amount FROM public.camp_adult_prices WHERE camp_id=c.id
  LOOP
    PERFORM private.camp_deposit(c,tariff);
    payable := payable OR tariff>0;
  END LOOP;
  IF NOT payable THEN RAISE EXCEPTION 'Avansul cere un tarif cu plată.' USING ERRCODE='23514'; END IF;
  RETURN NULL;
END $$;

CREATE CONSTRAINT TRIGGER validate_deposit AFTER INSERT OR UPDATE ON public.camps
DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION private.validate_camp_deposit();
CREATE CONSTRAINT TRIGGER validate_child_deposit AFTER INSERT OR UPDATE OR DELETE ON public.camp_age_prices
DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION private.validate_camp_deposit();
CREATE CONSTRAINT TRIGGER validate_adult_deposit AFTER INSERT OR UPDATE OR DELETE ON public.camp_adult_prices
DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION private.validate_camp_deposit();

DO $patch$
DECLARE
  f text;
BEGIN
  SELECT pg_get_functiondef(oid) INTO STRICT f FROM pg_proc WHERE pronamespace='public'::regnamespace
    AND proname='delete_my_account' AND md5(replace(prosrc,chr(13),''))='779575688691206665d81e59780c9e6d';
  EXECUTE replace(f,'v_retained := EXISTS (SELECT FROM public.payments',
    'v_retained := EXISTS (SELECT FROM public.payments WHERE enrollment_id = ANY (v_enrollments) AND deposit_paid_at IS NOT NULL)
        OR EXISTS (SELECT FROM public.payments');
  SELECT pg_get_functiondef(oid) INTO STRICT f FROM pg_proc WHERE pronamespace='public'::regnamespace
    AND proname='admin_audit_log' AND md5(replace(prosrc,chr(13),''))='6b86126b0639909f429891774721fbe8';
  EXECUTE replace(f,$old$CASE WHEN l.action IN ('payment.refund', 'payment.refund_fail')$old$,
    $code$CASE WHEN l.action IN ('payment.deposit','payment.balance') THEN
                   jsonb_build_object('amount',l.metadata->'amount','currency',l.metadata->'currency','method',l.metadata->'method')
               WHEN l.action IN ('payment.refund', 'payment.refund_fail')$code$);

  SELECT pg_get_functiondef(oid) INTO STRICT f FROM pg_proc WHERE pronamespace='public'::regnamespace
    AND proname='save_camp_offer' AND md5(replace(prosrc,chr(13),''))='0e7d51ab13a3b7943ea2838a6c78c65b';
  EXECUTE replace(f,'allow_cash = v_fields.allow_cash,',$code$allow_cash = v_fields.allow_cash,
        deposit_mode = CASE WHEN p_metadata ?| ARRAY['deposit_mode','deposit_value'] THEN v_fields.deposit_mode ELSE camps.deposit_mode END,
        deposit_value = CASE WHEN p_metadata ?| ARRAY['deposit_mode','deposit_value'] THEN v_fields.deposit_value ELSE camps.deposit_value END,$code$);

  SELECT pg_get_functiondef(oid) INTO STRICT f FROM pg_proc WHERE pronamespace='public'::regnamespace
    AND proname='save_enrollment_batch' AND md5(replace(prosrc,chr(13),''))='21036343015da93ca436d1440975ff75';
  EXECUTE replace(f,'IF v_payment.id IS NULL THEN',$code$IF p_kind='CAMP' AND v_amount>0 AND v_payment.id IS NULL AND
            (coalesce(v_quote->>'depositMode','OFF') <> v_offer->>'deposit_mode'
            OR coalesce(v_quote->>'depositValue','0') <> v_offer->>'deposit_value') THEN
            RAISE EXCEPTION 'Avansul s-a schimbat.' USING ERRCODE='23514', DETAIL='PRICE_CHANGED';
        END IF;
        IF v_payment.id IS NULL THEN$code$);

  SELECT pg_get_functiondef(oid) INTO STRICT f FROM pg_proc WHERE pronamespace='public'::regnamespace
    AND proname='apply_enrollment_payment_result' AND md5(replace(prosrc,chr(13),''))='0772cfd4d80c1da3db56f0b9059228f4';
  EXECUTE replace(f,'IF v_payment.method IS DISTINCT FROM p_method',$code$IF v_payment.deposit_amount>0 THEN
        RAISE EXCEPTION 'Confirmă separat avansul și soldul.' USING ERRCODE='23514';
    END IF;
    IF v_payment.method IS DISTINCT FROM p_method$code$);
END $patch$;

CREATE FUNCTION private.freeze_camp_deposit() RETURNS trigger LANGUAGE plpgsql SET search_path='' AS $$
DECLARE
  c public.camps;
BEGIN
  IF TG_OP='UPDATE' THEN
    IF NEW.deposit_amount IS DISTINCT FROM OLD.deposit_amount OR (OLD.deposit_amount>0 AND (
      NEW.enrollment_id<>OLD.enrollment_id OR NEW.amount<>OLD.amount OR
      NEW.pricing_snapshot IS DISTINCT FROM OLD.pricing_snapshot OR
      (OLD.deposit_paid_at IS NOT NULL AND NEW.deposit_paid_at IS DISTINCT FROM OLD.deposit_paid_at) OR
      (current_user NOT IN ('postgres','supabase_admin') AND
        (NEW.deposit_paid_at IS DISTINCT FROM OLD.deposit_paid_at OR NEW.status<>OLD.status OR NEW.paid_at IS DISTINCT FROM OLD.paid_at))
    )) THEN RAISE EXCEPTION 'Plată în două tranșe protejată.' USING ERRCODE='23514'; END IF;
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
CREATE TRIGGER freeze_camp_deposit BEFORE INSERT OR UPDATE ON public.payments
FOR EACH ROW EXECUTE FUNCTION private.freeze_camp_deposit();

CREATE FUNCTION public.confirm_camp_installment(p_payment_id uuid,p_part text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE
  e public.enrollments;
  p public.payments;
  actor text := public.get_my_role();
BEGIN
  SELECT en.* INTO e FROM public.enrollments en JOIN public.payments pay ON pay.enrollment_id=en.id
    WHERE pay.id=p_payment_id AND en.kind='CAMP' FOR UPDATE OF en;
  IF NOT FOUND OR actor IS NULL OR NOT EXISTS (
    SELECT 1 FROM public.camps c LEFT JOIN public.clubs club ON club.id=c.club_id
    WHERE c.id=e.entity_id AND (actor='ADMIN' OR club.owner_user_id=auth.uid()
      OR (actor='COACH' AND c.club_id IS NULL AND c.coach_id=auth.uid()))
  ) THEN RAISE EXCEPTION 'Acces refuzat.' USING ERRCODE='42501'; END IF;
  SELECT * INTO p FROM public.payments WHERE id=p_payment_id AND enrollment_id=e.id FOR UPDATE;
  IF NOT FOUND OR p.deposit_amount<=0 OR e.status='CANCELLED' OR p_part IS NULL OR p_part NOT IN ('DEPOSIT','BALANCE')
    THEN RAISE EXCEPTION 'Tranșă invalidă.' USING ERRCODE='23514'; END IF;
  IF p_part='DEPOSIT' AND p.deposit_paid_at IS NOT NULL THEN RETURN; END IF;
  IF p_part='BALANCE' AND p.status='SUCCEEDED' THEN RETURN; END IF;
  IF p.status<>'PENDING' OR e.status<>'PENDING' THEN RAISE EXCEPTION 'Plată indisponibilă.' USING ERRCODE='23514'; END IF;
  IF p_part='DEPOSIT' THEN
    UPDATE public.payments SET deposit_paid_at=clock_timestamp(),updated_at=clock_timestamp() WHERE id=p.id;
  ELSIF p.deposit_paid_at IS NULL THEN
    RAISE EXCEPTION 'Confirmă întâi avansul.' USING ERRCODE='23514';
  ELSE
    UPDATE public.payments SET status='SUCCEEDED',paid_at=clock_timestamp(),updated_at=clock_timestamp() WHERE id=p.id;
    UPDATE public.enrollments SET status='ACTIVE' WHERE id=e.id;
  END IF;
  IF actor='ADMIN' THEN
    PERFORM private.write_admin_audit(auth.uid(),
      CASE WHEN p_part='DEPOSIT' THEN 'payment.deposit' ELSE 'payment.balance' END,
      'payments',p.id,jsonb_build_object('currency',p.currency,'method',p.method,
        'amount',CASE WHEN p_part='DEPOSIT' THEN p.deposit_amount ELSE p.amount-p.deposit_amount END));
  END IF;
END $$;
REVOKE ALL ON FUNCTION public.confirm_camp_installment(uuid,text) FROM PUBLIC, anon, service_role;
GRANT EXECUTE ON FUNCTION public.confirm_camp_installment(uuid,text) TO authenticated;

ALTER FUNCTION public.get_cash_payments() SET SCHEMA private;
ALTER FUNCTION public.get_admin_payments(timestamptz,timestamptz) SET SCHEMA private;
REVOKE ALL ON FUNCTION private.get_cash_payments(),private.get_admin_payments(timestamptz,timestamptz)
  FROM PUBLIC,authenticated,anon,service_role;

CREATE FUNCTION public.get_cash_payments()
RETURNS TABLE(payment_id uuid,enrollment_id uuid,kind text,entity_id uuid,offer_title text,
  participant_name text,is_adult boolean,sessions integer,amount bigint,currency text,status text,
  created_at timestamptz,paid_at timestamptz,deposit_amount bigint,deposit_paid_at timestamptz,
  collected_amount bigint,balance_amount bigint)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
  SELECT h.*,p.deposit_amount,p.deposit_paid_at,
    CASE WHEN h.status IN ('SUCCEEDED','PARTIAL') THEN h.amount-p.amount_refunded
         WHEN p.deposit_paid_at IS NOT NULL THEN p.deposit_amount ELSE 0 END,
    CASE WHEN h.status IN ('SUCCEEDED','PARTIAL') THEN 0
         WHEN p.deposit_paid_at IS NOT NULL THEN h.amount-p.deposit_amount ELSE h.amount END
  FROM private.get_cash_payments() h JOIN public.payments p ON p.id=h.payment_id
  ORDER BY h.status='PENDING' DESC,h.created_at DESC,h.payment_id
$$;

CREATE FUNCTION public.get_admin_payments(p_from timestamptz,p_to timestamptz)
RETURNS TABLE(source text,id uuid,kind text,offer_title text,participant_name text,is_adult boolean,
  payer_name text,payer_email text,receiver_name text,method text,card_brand text,card_last4 text,
  amount bigint,amount_refunded bigint,stripe_fee_amount bigint,currency text,status text,gateway_ref text,
  created_at timestamptz,paid_at timestamptz,enrollment_status text,refunds jsonb,transferred boolean,
  receiver_kind text,platform_fee_amount bigint,organizer_payout_amount bigint,
  deposit_amount bigint,deposit_paid_at timestamptz,collected_amount bigint,balance_amount bigint)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
  SELECT h.*,coalesce(p.deposit_amount,0),p.deposit_paid_at,
    CASE WHEN h.status IN ('SUCCEEDED','PARTIAL','REFUNDED') THEN h.amount-coalesce(h.amount_refunded,0)
         WHEN p.deposit_paid_at IS NOT NULL THEN p.deposit_amount ELSE 0 END,
    CASE WHEN h.status IN ('SUCCEEDED','PARTIAL','REFUNDED') OR h.enrollment_status='CANCELLED' THEN 0
         WHEN p.deposit_paid_at IS NOT NULL THEN h.amount-p.deposit_amount ELSE h.amount END
  FROM private.get_admin_payments(p_from,p_to) h LEFT JOIN public.payments p ON h.source='PAYMENT' AND p.id=h.id
  ORDER BY coalesce(h.paid_at,h.created_at) DESC,h.id
$$;
REVOKE ALL ON FUNCTION public.get_cash_payments(),public.get_admin_payments(timestamptz,timestamptz) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.get_cash_payments(),public.get_admin_payments(timestamptz,timestamptz) TO authenticated,service_role;

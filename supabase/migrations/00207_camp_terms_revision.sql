-- Edit tokens are independent of checkout hashes, including for OFF and {}.
ALTER TABLE public.camps ADD COLUMN deposit_terms_revision uuid NOT NULL DEFAULT gen_random_uuid();

CREATE FUNCTION private.guard_camp_terms_edit() RETURNS trigger LANGUAGE plpgsql SET search_path='' AS $$
DECLARE
  expected text := nullif(current_setting('motion.camp_terms_expected', true), '');
BEGIN
  IF TG_OP='INSERT' THEN
    NEW.deposit_terms_revision := gen_random_uuid();
    RETURN NEW;
  END IF;
  -- OLD is the locked row, including a concurrent writer's committed changes.
  IF (expected IS NOT NULL OR (current_user IN ('anon','authenticated') AND NEW.deposit_terms IS DISTINCT FROM OLD.deposit_terms))
     AND expected IS DISTINCT FROM OLD.deposit_terms_revision::text THEN
    RAISE EXCEPTION 'CAMP_DEPOSIT_TERMS_CONFLICT' USING ERRCODE='PT409';
  END IF;
  NEW.deposit_terms_revision := CASE WHEN NEW.deposit_terms IS DISTINCT FROM OLD.deposit_terms
      OR (NEW.deposit_mode='OFF') IS DISTINCT FROM (OLD.deposit_mode='OFF')
    THEN gen_random_uuid() ELSE OLD.deposit_terms_revision END;
  RETURN NEW;
END $$;
CREATE TRIGGER guard_camp_terms_edit BEFORE INSERT OR UPDATE ON public.camps
FOR EACH ROW EXECUTE FUNCTION private.guard_camp_terms_edit();

DO $patch$
DECLARE f text;
BEGIN
  SELECT pg_get_functiondef(oid) INTO STRICT f FROM pg_proc WHERE pronamespace='public'::regnamespace
    AND proname='save_camp_offer' AND position('ELSE camps.deposit_terms END' in prosrc)>0
    AND position('v_rules TEXT;' in prosrc)>0 AND position('ON CONFLICT (id) DO NOTHING;' in prosrc)>0
    AND position('UPDATE public.camps SET title' in prosrc)>0;
  f := replace(f,'v_rules TEXT;', 'v_rules TEXT; v_created boolean := false;');
  f := replace(f,'ON CONFLICT (id) DO NOTHING;', 'ON CONFLICT (id) DO NOTHING; v_created := FOUND;');
  f := replace(f,'UPDATE public.camps SET title',$code$IF p_metadata ? 'deposit_terms' THEN
        IF v_created AND NOT (p_metadata ? 'expected_deposit_terms_revision') THEN
            PERFORM set_config('motion.camp_terms_expected', deposit_terms_revision::text, true)
            FROM public.camps WHERE id=p_camp_id;
        ELSE
            PERFORM set_config('motion.camp_terms_expected',
                coalesce(nullif(p_metadata->>'expected_deposit_terms_revision',''),'missing'), true);
        END IF;
    END IF;
    UPDATE public.camps SET title$code$);
  f := replace(f,'PERFORM public.save_camp_offer_pricing(', $code$PERFORM set_config('motion.camp_terms_expected','',true);
    PERFORM public.save_camp_offer_pricing($code$);
  EXECUTE f;
END $patch$;
-- Scope the trigger input to this invocation, including exception paths.
ALTER FUNCTION public.save_camp_offer(uuid,jsonb,uuid,uuid,bigint,text,bigint,jsonb,text,jsonb,jsonb)
  SET motion.camp_terms_expected TO '';

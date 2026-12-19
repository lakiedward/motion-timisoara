CREATE FUNCTION private.assert_capacity_covers_enrolled(p_kind TEXT, p_offer_id UUID, p_capacity INTEGER)
RETURNS INTEGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_enrolled INTEGER;
    v_people TEXT;
BEGIN
    SELECT count(*) INTO v_enrolled FROM public.enrollments
    WHERE kind = p_kind AND entity_id = p_offer_id AND status IN ('PENDING', 'ACTIVE');
    IF p_capacity < v_enrolled THEN
        v_people := CASE
            WHEN v_enrolled = 1 THEN 'Este deja 1 înscris'
            WHEN v_enrolled % 100 BETWEEN 1 AND 19 THEN format('Sunt deja %s înscriși', v_enrolled)
            ELSE format('Sunt deja %s de înscriși', v_enrolled)
        END;
        RAISE EXCEPTION '%, cu tot cu plățile în așteptare. Numărul total de locuri nu poate fi mai mic de %.', v_people, v_enrolled
            USING ERRCODE = '23514', HINT = 'capacity_below_enrolled',
                DETAIL = jsonb_build_object('enrolled', v_enrolled)::TEXT;
    END IF;
    RETURN v_enrolled;
END;
$$;
REVOKE ALL ON FUNCTION private.assert_capacity_covers_enrolled(TEXT, UUID, INTEGER) FROM PUBLIC, anon, authenticated;

CREATE FUNCTION private.guard_offer_capacity()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
    PERFORM private.assert_capacity_covers_enrolled(TG_ARGV[0], NEW.id, NEW.capacity);
    RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION private.guard_offer_capacity() FROM PUBLIC, anon, authenticated;

CREATE TRIGGER courses_capacity_guard
    BEFORE UPDATE ON public.courses FOR EACH ROW
    WHEN (NEW.capacity IS DISTINCT FROM OLD.capacity)
    EXECUTE FUNCTION private.guard_offer_capacity('COURSE');
CREATE TRIGGER activities_capacity_guard
    BEFORE UPDATE ON public.activities FOR EACH ROW
    WHEN (NEW.capacity IS DISTINCT FROM OLD.capacity)
    EXECUTE FUNCTION private.guard_offer_capacity('ACTIVITY');
CREATE TRIGGER camps_capacity_guard
    BEFORE UPDATE ON public.camps FOR EACH ROW
    WHEN (NEW.capacity IS DISTINCT FROM OLD.capacity)
    EXECUTE FUNCTION private.guard_offer_capacity('CAMP');

CREATE FUNCTION private.lock_managed_offer(p_kind TEXT, p_offer_id UUID)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
    IF (CASE p_kind
        WHEN 'COURSE' THEN public.pot_administra_curs(p_offer_id)
        WHEN 'ACTIVITY' THEN public.pot_administra_activitate(p_offer_id)
        WHEN 'CAMP' THEN public.pot_administra_tabara(p_offer_id)
    END) IS DISTINCT FROM true THEN
        RAISE EXCEPTION 'Oferta nu există sau nu ai acces la ea.' USING ERRCODE = '42501', HINT = 'not_found';
    END IF;
    CASE p_kind
        WHEN 'COURSE' THEN PERFORM 1 FROM public.courses WHERE id = p_offer_id FOR UPDATE;
        WHEN 'ACTIVITY' THEN PERFORM 1 FROM public.activities WHERE id = p_offer_id FOR UPDATE;
        ELSE PERFORM 1 FROM public.camps WHERE id = p_offer_id FOR UPDATE;
    END CASE;
END;
$$;
REVOKE ALL ON FUNCTION private.lock_managed_offer(TEXT, UUID) FROM PUBLIC, anon, authenticated;

CREATE FUNCTION public.check_offer_capacity(p_kind TEXT, p_offer_id UUID, p_capacity INTEGER)
RETURNS INTEGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
    PERFORM private.lock_managed_offer(p_kind, p_offer_id);
    RETURN private.assert_capacity_covers_enrolled(p_kind, p_offer_id, p_capacity);
END;
$$;

CREATE FUNCTION public.set_offer_free_spots(p_kind TEXT, p_offer_id UUID, p_free_spots INTEGER)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_enrolled INTEGER;
    v_capacity INTEGER;
BEGIN
    IF p_free_spots IS NULL OR p_free_spots NOT BETWEEN 0 AND 10000 THEN
        RAISE EXCEPTION 'Numărul de locuri libere trebuie să fie între 0 și 10.000.' USING ERRCODE = '22023';
    END IF;
    PERFORM private.lock_managed_offer(p_kind, p_offer_id);
    v_enrolled := private.assert_capacity_covers_enrolled(p_kind, p_offer_id, NULL);
    v_capacity := v_enrolled + p_free_spots;
    IF v_capacity NOT BETWEEN 1 AND 10000 THEN
        RAISE EXCEPTION 'Numărul total de locuri trebuie să fie între 1 și 10.000. Acum ar fi %.', v_capacity USING ERRCODE = '22023';
    END IF;
    CASE p_kind
        WHEN 'COURSE' THEN UPDATE public.courses SET capacity = v_capacity WHERE id = p_offer_id;
        WHEN 'ACTIVITY' THEN UPDATE public.activities SET capacity = v_capacity WHERE id = p_offer_id;
        ELSE UPDATE public.camps SET capacity = v_capacity WHERE id = p_offer_id;
    END CASE;
    RETURN jsonb_build_object('enrolled', v_enrolled, 'freeSpots', p_free_spots, 'capacity', v_capacity);
END;
$$;

REVOKE ALL ON FUNCTION public.check_offer_capacity(TEXT, UUID, INTEGER) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.set_offer_free_spots(TEXT, UUID, INTEGER) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.check_offer_capacity(TEXT, UUID, INTEGER) TO authenticated;
GRANT EXECUTE ON FUNCTION public.set_offer_free_spots(TEXT, UUID, INTEGER) TO authenticated;

-- Web receives one generic envelope per unread item. Android keeps its original sources.
-- Device creation time + version + role record the explicit web opt-in.
ALTER TABLE public.push_devices ADD COLUMN consent_version text, ADD COLUMN consent_role text;
CREATE FUNCTION private.scrub_web_token() RETURNS trigger
LANGUAGE plpgsql SET search_path='' AS $$
BEGIN
 IF NEW.platform='web' AND NEW.revoked_at IS NOT NULL THEN NEW.token:='revoked:'||NEW.id::text; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER scrub_web_token BEFORE UPDATE OF revoked_at ON public.push_devices
FOR EACH ROW EXECUTE FUNCTION private.scrub_web_token();
-- Legacy browser grants do not cover the new inbox categories.
UPDATE public.push_devices SET revoked_at=coalesce(revoked_at,now()) WHERE platform='web';
CREATE FUNCTION private.invalidate_web_consent() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
 UPDATE public.push_devices SET revoked_at=now()
 WHERE user_id=NEW.id AND platform='web' AND revoked_at IS NULL;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION private.invalidate_web_consent(),private.scrub_web_token() FROM PUBLIC,anon,authenticated,service_role;
CREATE TRIGGER invalidate_web_consent AFTER UPDATE OF role,deleted_at,enabled ON public.profiles
FOR EACH ROW WHEN (OLD.role IS DISTINCT FROM NEW.role OR NOT NEW.enabled OR NEW.deleted_at IS NOT NULL)
EXECUTE FUNCTION private.invalidate_web_consent();

ALTER TABLE private.push_events DROP CONSTRAINT push_events_source_type_check;
ALTER TABLE private.push_events ADD CONSTRAINT push_events_source_type_check
 CHECK (source_type IN ('course_announcement','club_announcement','attendance','course','camp','feedback_round','inbox'));

CREATE FUNCTION private.queue_web_inbox() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
 IF EXISTS (SELECT FROM public.push_devices d JOIN public.push_preferences p USING(user_id)
            WHERE d.user_id=NEW.recipient AND p.enabled AND d.platform='web' AND d.revoked_at IS NULL
              AND d.created_at<=NEW.created_at) THEN
    INSERT INTO private.push_events(source_type,source_id,inbox_checked_at,expires_at)
    VALUES('inbox',NEW.id,now(),now()+interval '1 hour') ON CONFLICT DO NOTHING;
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER inbox_web AFTER INSERT ON private.notification_inbox
FOR EACH ROW EXECUTE FUNCTION private.queue_web_inbox();

CREATE FUNCTION private.remove_web_inbox() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
 DELETE FROM private.push_events WHERE source_type='inbox' AND source_id=OLD.id;
 RETURN OLD;
END $$;
CREATE TRIGGER inbox_web_delete AFTER DELETE ON private.notification_inbox
FOR EACH ROW EXECUTE FUNCTION private.remove_web_inbox();

CREATE FUNCTION private.device_message(ev private.push_events,d public.push_devices)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
BEGIN
 IF d.platform='android' AND ev.source_type<>'inbox' THEN
   RETURN private.push_message(ev,d.user_id);
 END IF;
 IF d.platform IS DISTINCT FROM 'web' OR ev.source_type IS DISTINCT FROM 'inbox'
    OR ev.cancelled_at IS NOT NULL OR ev.expires_at<=now() OR ev.not_before>now() THEN RETURN NULL; END IF;
 IF NOT EXISTS (
   SELECT FROM private.notification_inbox n JOIN public.profiles p ON p.id=n.recipient
   WHERE n.id=ev.source_id AND n.recipient=d.user_id AND n.audience=p.role
     AND p.enabled AND p.deleted_at IS NULL AND n.read_at IS NULL AND d.created_at<=n.created_at
     AND (n.kind NOT IN ('announcement','attendance','feedback','course','camp') OR EXISTS (
       SELECT FROM private.push_events src WHERE src.id=CASE WHEN n.kind IN ('announcement','attendance','feedback','course','camp') THEN n.event_key::uuid END
         AND src.source_type<>'inbox' AND private.push_message(src,d.user_id) IS NOT NULL))
 ) THEN RETURN NULL; END IF;
 RETURN jsonb_build_object('eventId',ev.id::text,'entityId',ev.id::text,'kind','inbox',
    'path','/account/notifications','title','Motion','body','Ai o notificare nouă în Motion',
    'expiresAt',floor(extract(epoch FROM ev.expires_at)*1000)::bigint::text);
END $$;
REVOKE ALL ON FUNCTION private.queue_web_inbox(),private.remove_web_inbox(),
 private.device_message(private.push_events,public.push_devices) FROM PUBLIC,anon,authenticated,service_role;

-- Keep RPC signatures and grants. Binding creation records device and session;
-- a token refresh never resets created_at. Keep the parent restriction on Android.
CREATE OR REPLACE FUNCTION private.require_push_parent() RETURNS UUID
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE v_user UUID := auth.uid(); v_session UUID := (auth.jwt()->>'session_id')::UUID;
BEGIN
    IF v_user IS NULL OR v_session IS NULL OR NOT EXISTS (
        SELECT FROM public.profiles p JOIN auth.sessions s ON s.user_id = p.id
        WHERE p.id = v_user AND p.enabled AND p.deleted_at IS NULL AND s.id = v_session
          AND (s.not_after IS NULL OR s.not_after > now())
    ) THEN RAISE EXCEPTION 'Valid push session required' USING ERRCODE = '42501'; END IF;
    RETURN v_user;
END;
$$;

CREATE OR REPLACE FUNCTION private.push_device_current(p_device public.push_devices) RETURNS BOOLEAN
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
    SELECT p_device.revoked_at IS NULL AND p_device.updated_at > now() - interval '30 days'
      AND EXISTS (SELECT FROM public.push_preferences pr JOIN public.profiles p ON p.id = pr.user_id
        JOIN auth.sessions s ON s.user_id = p.id AND s.id = p_device.session_id
        WHERE p.id = p_device.user_id AND p.enabled AND p.deleted_at IS NULL AND ((p.role='PARENT' AND p_device.platform='android')
          OR (p_device.platform='web' AND p_device.consent_version='web-inbox-v1' AND p_device.consent_role=p.role)) AND pr.enabled
          AND (s.not_after IS NULL OR s.not_after > now()));
$$;

CREATE OR REPLACE FUNCTION public.claim_push_deliveries(p_limit INTEGER DEFAULT 20) RETURNS JSONB
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE v_event private.push_events; v_delivery private.push_deliveries; v_device public.push_devices; v_rows JSONB := '[]'::JSONB; v_lease UUID;
BEGIN
    IF p_limit IS NULL OR p_limit NOT BETWEEN 1 AND 50 THEN RAISE EXCEPTION 'Invalid batch size' USING ERRCODE = '22023'; END IF;
    FOR v_event IN SELECT * FROM private.push_events WHERE expanded_at IS NULL AND cancelled_at IS NULL
        AND not_before <= now() ORDER BY not_before, id LIMIT 50 FOR UPDATE SKIP LOCKED LOOP
        IF v_event.expires_at > now() THEN
            INSERT INTO private.push_deliveries(event_id, user_id, binding_id)
            SELECT v_event.id, d.user_id, d.id FROM public.push_devices d
            WHERE d.created_at <= GREATEST(v_event.created_at, v_event.not_before)
              AND private.push_device_current(d) AND private.device_message(v_event, d) IS NOT NULL
            ON CONFLICT DO NOTHING;
        END IF;
        UPDATE private.push_events SET expanded_at = now() WHERE id = v_event.id;
    END LOOP;
    UPDATE private.push_deliveries SET state = 'dead', outcome_code = 'ATTEMPTS_EXHAUSTED', lease_id = NULL, lease_until = NULL, updated_at = now()
    WHERE state = 'sending' AND lease_until <= now() AND attempts >= 5;
    FOR v_delivery IN SELECT * FROM private.push_deliveries
        WHERE (state = 'pending' AND available_at <= now()) OR (state = 'sending' AND lease_until <= now() AND attempts < 5)
        ORDER BY available_at, id LIMIT p_limit FOR UPDATE SKIP LOCKED LOOP
        SELECT * INTO v_event FROM private.push_events WHERE id = v_delivery.event_id;
        SELECT * INTO v_device FROM public.push_devices WHERE id = v_delivery.binding_id;
        IF private.push_device_current(v_device) IS DISTINCT FROM TRUE OR private.device_message(v_event, v_device) IS NULL THEN
            UPDATE private.push_deliveries SET state = 'skipped', outcome_code = 'NO_LONGER_ELIGIBLE', lease_id = NULL, lease_until = NULL, updated_at = now() WHERE id = v_delivery.id;
            CONTINUE;
        END IF;
        v_lease := gen_random_uuid();
        UPDATE private.push_deliveries SET state = 'sending', attempts = attempts + 1,
            lease_id = v_lease, lease_until = now() + interval '2 minutes', updated_at = now() WHERE id = v_delivery.id;
        v_rows := v_rows || jsonb_build_array(jsonb_build_object('deliveryId', v_delivery.id, 'leaseId', v_lease));
    END LOOP;
    RETURN v_rows;
END;
$$;

CREATE OR REPLACE FUNCTION public.register_push_device(p_installation_id UUID, p_binding_id UUID, p_token TEXT, p_platform TEXT DEFAULT 'android') RETURNS VOID
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE v_user UUID := private.require_push_parent(); v_existing public.push_devices; v_lock TEXT;
    v_opt_in boolean:=p_platform='web-inbox-v1'; v_role text;
BEGIN
    IF v_opt_in THEN p_platform:='web'; END IF;
    SELECT role INTO v_role FROM public.profiles WHERE id=v_user FOR SHARE;
    IF p_platform='android' AND private.notification_role() IS DISTINCT FROM 'PARENT' THEN
        RAISE EXCEPTION 'Parent required' USING ERRCODE='42501';
    END IF;
    IF p_installation_id IS NULL OR p_binding_id IS NULL OR p_token IS NULL OR p_platform IS NULL
       OR p_platform NOT IN ('android', 'web')
       OR length(p_token) NOT BETWEEN 20 AND 4096 OR p_token ~ '[[:space:]]'
       OR (p_platform = 'web' AND NOT private.web_push_subscription_valid(p_token)) THEN
        RAISE EXCEPTION 'Invalid device registration' USING ERRCODE = '22023';
    END IF;
    PERFORM pg_advisory_xact_lock(hashtextextended('push-user:' || v_user::TEXT, 0));
    FOR v_lock IN SELECT unnest(ARRAY['push-binding:' || p_binding_id::TEXT, 'push-installation:' || p_installation_id::TEXT, 'push-token:' || md5(p_token)]) ORDER BY 1 LOOP
        PERFORM pg_advisory_xact_lock(hashtextextended(v_lock, 0));
    END LOOP;
    IF NOT COALESCE((SELECT enabled FROM public.push_preferences WHERE user_id = v_user), false) THEN
        RAISE EXCEPTION 'Push is disabled' USING ERRCODE = '42501';
    END IF;
    SELECT * INTO v_existing FROM public.push_devices WHERE id = p_binding_id FOR UPDATE;
    -- Plain web is refresh only. Old clients cannot silently opt in.
    IF p_platform='web' AND v_existing.id IS NULL AND NOT v_opt_in THEN
        RAISE EXCEPTION 'Explicit browser consent required' USING ERRCODE='42501';
    END IF;
    IF EXISTS (SELECT FROM private.push_binding_revocations WHERE id = p_binding_id)
       OR (FOUND AND (v_existing.user_id <> v_user OR v_existing.installation_id <> p_installation_id
           OR v_existing.platform <> p_platform
           OR v_existing.session_id <> (auth.jwt()->>'session_id')::UUID OR v_existing.revoked_at IS NOT NULL)) THEN
        RAISE EXCEPTION 'New device binding required' USING ERRCODE = '42501';
    END IF;
    UPDATE public.push_devices SET revoked_at = now(), updated_at = now()
    WHERE id <> p_binding_id AND revoked_at IS NULL AND (installation_id = p_installation_id OR token = p_token);
    INSERT INTO public.push_devices(id, installation_id, user_id, session_id, token, platform, consent_version, consent_role)
    VALUES (p_binding_id, p_installation_id, v_user, (auth.jwt()->>'session_id')::UUID, p_token, p_platform,
            CASE WHEN v_opt_in THEN 'web-inbox-v1' END,CASE WHEN v_opt_in THEN v_role END)
    ON CONFLICT (id) DO UPDATE SET token = EXCLUDED.token, updated_at = now();
END;
$$;

CREATE OR REPLACE FUNCTION public.prepare_push_delivery(p_delivery_id UUID, p_lease_id UUID) RETURNS JSONB
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE v_delivery private.push_deliveries; v_event private.push_events; v_device public.push_devices; v_data JSONB;
BEGIN
    SELECT * INTO v_delivery FROM private.push_deliveries WHERE id = p_delivery_id AND state = 'sending'
      AND lease_id = p_lease_id AND lease_until > now() FOR UPDATE;
    IF NOT FOUND THEN RETURN NULL; END IF;
    SELECT * INTO v_event FROM private.push_events WHERE id = v_delivery.event_id;
    SELECT * INTO v_device FROM public.push_devices WHERE id = v_delivery.binding_id;
    v_data := private.device_message(v_event, v_device);
    IF private.push_device_current(v_device) IS DISTINCT FROM TRUE OR v_data IS NULL THEN
        UPDATE private.push_deliveries SET state = 'skipped', outcome_code = 'NO_LONGER_ELIGIBLE', lease_id = NULL, lease_until = NULL, updated_at = now() WHERE id = p_delivery_id;
        RETURN NULL;
    END IF;
    UPDATE private.push_deliveries SET token_hash = md5(v_device.token) WHERE id = p_delivery_id;
    RETURN jsonb_build_object('token', v_device.token, 'platform', v_device.platform,
        'data', v_data || jsonb_build_object('bindingId', v_device.id::TEXT),
        'ttlSeconds', LEAST(3600, floor(extract(epoch FROM v_event.expires_at - now()))::INTEGER));
END;
$$;

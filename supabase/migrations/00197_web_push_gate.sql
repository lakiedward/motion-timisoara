-- Fail closed. No client-controlled flag or session override. Only replace this
-- function in an isolated rollback test or a separately approved migration.
CREATE FUNCTION private.web_push_open() RETURNS boolean
LANGUAGE sql STABLE SET search_path='' AS $$ SELECT false $$;
REVOKE ALL ON FUNCTION private.web_push_open() FROM PUBLIC,anon,authenticated,service_role;

CREATE FUNCTION public.web_push_enabled() RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 SELECT private.web_push_open() AND private.notification_role() IS NOT NULL
 AND NOT EXISTS (SELECT FROM private.notification_objections WHERE recipient=auth.uid())
$$;
REVOKE ALL ON FUNCTION public.web_push_enabled() FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.web_push_enabled() TO authenticated;

-- Existing INSERT ... ON CONFLICT also passes through this guard on refresh.
CREATE FUNCTION private.require_web_push_open() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
 IF NOT private.web_push_open() THEN
   RAISE EXCEPTION 'Web push unavailable' USING ERRCODE='42501';
 END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION private.require_web_push_open() FROM PUBLIC,anon,authenticated,service_role;
CREATE TRIGGER gate_web BEFORE INSERT OR UPDATE ON public.push_devices
FOR EACH ROW WHEN (NEW.platform='web' AND NEW.revoked_at IS NULL)
EXECUTE FUNCTION private.require_web_push_open();

-- Remove only inbox envelopes, never shared native sources. Scrub any web
-- addresses registered between 00195 and this migration via the 00195 trigger.
UPDATE public.push_devices SET revoked_at=now() WHERE platform='web' AND revoked_at IS NULL;
DELETE FROM private.push_deliveries l USING public.push_devices d
 WHERE d.id=l.binding_id AND d.platform='web';
DELETE FROM private.push_events WHERE source_type='inbox';

CREATE OR REPLACE FUNCTION private.queue_web_inbox() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
 IF private.web_push_open() AND EXISTS (SELECT FROM public.push_devices d JOIN public.push_preferences p USING(user_id)
            WHERE d.user_id=NEW.recipient AND p.enabled AND d.platform='web' AND d.revoked_at IS NULL
              AND d.created_at<=NEW.created_at) THEN
    INSERT INTO private.push_events(source_type,source_id,inbox_checked_at,expires_at)
    VALUES('inbox',NEW.id,now(),now()+interval '1 hour') ON CONFLICT DO NOTHING;
 END IF;
 RETURN NEW;
END $$;

CREATE OR REPLACE FUNCTION private.push_device_current(p_device public.push_devices) RETURNS BOOLEAN
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
    SELECT p_device.revoked_at IS NULL AND p_device.updated_at > now() - interval '30 days'
      AND EXISTS (SELECT FROM public.push_preferences pr JOIN public.profiles p ON p.id = pr.user_id
        JOIN auth.sessions s ON s.user_id = p.id AND s.id = p_device.session_id
        WHERE p.id = p_device.user_id AND p.enabled AND p.deleted_at IS NULL AND ((p.role='PARENT' AND p_device.platform='android')
          OR (p_device.platform='web' AND private.web_push_open() AND p_device.consent_version='web-inbox-v1' AND p_device.consent_role=p.role)) AND pr.enabled
          AND (s.not_after IS NULL OR s.not_after > now()));
$$;

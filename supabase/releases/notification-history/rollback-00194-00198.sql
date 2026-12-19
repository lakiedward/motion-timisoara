BEGIN;
SET LOCAL lock_timeout = '5s';

DO $guard$
BEGIN
    IF to_regclass('private.mcp_inbox_grants') IS NOT NULL THEN
        RAISE EXCEPTION 'Anulează întâi 00199.';
    END IF;
    IF (SELECT active FROM cron.job WHERE jobname = 'dispatch-parent-push') THEN
        RAISE EXCEPTION 'Oprește întâi jobul dispatch-parent-push (pause.sql).';
    END IF;
    IF EXISTS (SELECT 1 FROM private.push_deliveries WHERE lease_until > now()) THEN
        RAISE EXCEPTION 'O notificare este încă în curs de trimitere. Așteaptă expirarea și reia.';
    END IF;
    IF EXISTS (SELECT 1 FROM private.notification_objections) THEN
        RAISE EXCEPTION 'Există opoziții salvate. Cere o decizie înainte de anulare.';
    END IF;
    PERFORM cron.unschedule('notification-import');
END;
$guard$;

DROP TRIGGER inbox_enrollment ON public.enrollments;
DROP TRIGGER inbox_balance ON public.enrollments;
DROP TRIGGER inbox_month ON public.enrollment_monthly_packages;
DROP TRIGGER inbox_payment ON public.payments;
DROP TRIGGER inbox_course ON public.course_occurrences;
DROP TRIGGER inbox_activity ON public.activities;
DROP TRIGGER inbox_camp ON public.camps;
DROP TRIGGER inbox_club ON public.clubs;
DROP TRIGGER inbox_coach ON public.club_coaches;
DROP TRIGGER inbox_review ON public.feedback_answers;
DROP TRIGGER inbox_web ON private.notification_inbox;
DROP TRIGGER inbox_web_delete ON private.notification_inbox;
DROP TRIGGER respect_objection ON private.notification_inbox;
DROP TRIGGER respect_web_objection ON public.push_devices;
DROP TRIGGER scrub_web_token ON public.push_devices;
DROP TRIGGER gate_web ON public.push_devices;
DROP TRIGGER invalidate_web_consent ON public.profiles;
DROP TRIGGER forget_objection ON public.profiles;

CREATE OR REPLACE FUNCTION public.claim_push_deliveries(p_limit integer DEFAULT 20)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE v_event private.push_events; v_delivery private.push_deliveries; v_device public.push_devices; v_rows JSONB := '[]'::JSONB; v_lease UUID;
BEGIN
    IF p_limit IS NULL OR p_limit NOT BETWEEN 1 AND 50 THEN RAISE EXCEPTION 'Invalid batch size' USING ERRCODE = '22023'; END IF;
    FOR v_event IN SELECT * FROM private.push_events WHERE expanded_at IS NULL AND cancelled_at IS NULL
        AND not_before <= now() ORDER BY not_before, id LIMIT 50 FOR UPDATE SKIP LOCKED LOOP
        IF v_event.expires_at > now() THEN
            INSERT INTO private.push_deliveries(event_id, user_id, binding_id)
            SELECT v_event.id, d.user_id, d.id FROM public.push_devices d
            WHERE d.created_at <= GREATEST(v_event.created_at, v_event.not_before)
              AND private.push_device_current(d) AND private.push_message(v_event, d.user_id) IS NOT NULL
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
        IF private.push_device_current(v_device) IS DISTINCT FROM TRUE OR private.push_message(v_event, v_delivery.user_id) IS NULL THEN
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
$function$
;

CREATE OR REPLACE FUNCTION private.notification_path(r text, k text)
 RETURNS text
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO ''
AS $function$
    SELECT CASE
        WHEN r='ADMIN' AND k='club_approval' THEN '/admin/clubs'
        WHEN r='PARENT' AND k='announcement' THEN '/account/announcements'
        WHEN r='PARENT' AND k='attendance' THEN '/account/attendance'
        WHEN r='PARENT' AND k='camp' THEN '/tabere'
        WHEN r='PARENT' AND k='course' THEN '/cursuri'
        ELSE '/account/notifications' END
$function$
;

CREATE OR REPLACE FUNCTION public.prepare_push_delivery(p_delivery_id uuid, p_lease_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE v_delivery private.push_deliveries; v_event private.push_events; v_device public.push_devices; v_data JSONB;
BEGIN
    SELECT * INTO v_delivery FROM private.push_deliveries WHERE id = p_delivery_id AND state = 'sending'
      AND lease_id = p_lease_id AND lease_until > now() FOR UPDATE;
    IF NOT FOUND THEN RETURN NULL; END IF;
    SELECT * INTO v_event FROM private.push_events WHERE id = v_delivery.event_id;
    SELECT * INTO v_device FROM public.push_devices WHERE id = v_delivery.binding_id;
    v_data := private.push_message(v_event, v_delivery.user_id);
    IF private.push_device_current(v_device) IS DISTINCT FROM TRUE OR v_data IS NULL THEN
        UPDATE private.push_deliveries SET state = 'skipped', outcome_code = 'NO_LONGER_ELIGIBLE', lease_id = NULL, lease_until = NULL, updated_at = now() WHERE id = p_delivery_id;
        RETURN NULL;
    END IF;
    UPDATE private.push_deliveries SET token_hash = md5(v_device.token) WHERE id = p_delivery_id;
    RETURN jsonb_build_object('token', v_device.token, 'platform', v_device.platform,
        'data', v_data || jsonb_build_object('bindingId', v_device.id::TEXT),
        'ttlSeconds', LEAST(3600, floor(extract(epoch FROM v_event.expires_at - now()))::INTEGER));
END;
$function$
;

CREATE OR REPLACE FUNCTION private.push_device_current(p_device push_devices)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
    SELECT p_device.revoked_at IS NULL AND p_device.updated_at > now() - interval '30 days'
      AND EXISTS (SELECT FROM public.push_preferences pr JOIN public.profiles p ON p.id = pr.user_id
        JOIN auth.sessions s ON s.user_id = p.id AND s.id = p_device.session_id
        WHERE p.id = p_device.user_id AND p.enabled AND p.role = 'PARENT' AND pr.enabled
          AND (s.not_after IS NULL OR s.not_after > now()));
$function$
;

CREATE OR REPLACE FUNCTION public.register_push_device(p_installation_id uuid, p_binding_id uuid, p_token text, p_platform text DEFAULT 'android'::text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE v_user UUID := private.require_push_parent(); v_existing public.push_devices; v_lock TEXT;
BEGIN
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
    IF EXISTS (SELECT FROM private.push_binding_revocations WHERE id = p_binding_id)
       OR (FOUND AND (v_existing.user_id <> v_user OR v_existing.installation_id <> p_installation_id
           OR v_existing.platform <> p_platform
           OR v_existing.session_id <> (auth.jwt()->>'session_id')::UUID OR v_existing.revoked_at IS NOT NULL)) THEN
        RAISE EXCEPTION 'New device binding required' USING ERRCODE = '42501';
    END IF;
    UPDATE public.push_devices SET revoked_at = now(), updated_at = now()
    WHERE id <> p_binding_id AND revoked_at IS NULL AND (installation_id = p_installation_id OR token = p_token);
    INSERT INTO public.push_devices(id, installation_id, user_id, session_id, token, platform)
    VALUES (p_binding_id, p_installation_id, v_user, (auth.jwt()->>'session_id')::UUID, p_token, p_platform)
    ON CONFLICT (id) DO UPDATE SET token = EXCLUDED.token, updated_at = now();
END;
$function$
;

CREATE OR REPLACE FUNCTION private.require_push_parent()
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE v_user UUID := auth.uid(); v_session UUID := (auth.jwt()->>'session_id')::UUID;
BEGIN
    IF v_user IS NULL OR v_session IS NULL OR NOT EXISTS (
        SELECT FROM public.profiles p JOIN auth.sessions s ON s.user_id = p.id
        WHERE p.id = v_user AND p.enabled AND p.role = 'PARENT' AND s.id = v_session
          AND (s.not_after IS NULL OR s.not_after > now())
    ) THEN RAISE EXCEPTION 'Valid parent session required' USING ERRCODE = '42501'; END IF;
    RETURN v_user;
END;
$function$
;

DROP FUNCTION private.device_message(private.push_events, public.push_devices);
DROP FUNCTION public.web_push_enabled();
DROP FUNCTION private.import_notifications(), private.notify_organizers(text, uuid, text, text),
    private.capture_enrollment_notice(), private.capture_session_notice(), private.capture_payment_notice(),
    private.capture_schedule_notice(), private.capture_club_notice(), private.capture_review_notice(),
    private.queue_web_inbox(), private.remove_web_inbox(), private.scrub_web_token(), private.invalidate_web_consent(),
    private.allow_history_insert(), private.apply_history_objection(uuid), private.guard_web_history_binding(),
    private.forget_history_objection(), private.require_web_push_open(), private.web_push_open();
DROP TABLE private.notification_objections;
DELETE FROM private.push_events WHERE source_type = 'inbox';
ALTER TABLE private.push_events DROP COLUMN inbox_checked_at,
    DROP CONSTRAINT push_events_source_type_check,
    ADD CONSTRAINT push_events_source_type_check CHECK (source_type IN
        ('course_announcement', 'club_announcement', 'attendance', 'course', 'camp', 'feedback_round'));
ALTER TABLE public.push_devices DROP COLUMN consent_version, DROP COLUMN consent_role;
DELETE FROM supabase_migrations.schema_migrations WHERE name IN ('notification_events', 'notification_web',
    'notification_objection', 'web_push_gate', 'service_history_only', 'notification_lock_order');
NOTIFY pgrst, 'reload schema';
COMMIT;

SET lock_timeout = '5s';

CREATE OR REPLACE FUNCTION pg_temp.notification_history(p_request BIGINT, p_profile UUID, p_action TEXT, p_apply BOOLEAN)
RETURNS JSONB
LANGUAGE plpgsql
SET search_path = ''
AS $$
DECLARE
    v_request private.data_requests;
    v_excluded BOOLEAN;
    v_notifications INTEGER;
    v_browsers INTEGER;
    v_assistants INTEGER := 0;
BEGIN
    PERFORM 1 FROM public.profiles WHERE id = p_profile AND deleted_at IS NULL FOR UPDATE;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Contul nu există sau este șters. Nu s-a schimbat nimic.';
    END IF;
    LOCK TABLE private.push_events IN EXCLUSIVE MODE;
    SELECT * INTO v_request FROM private.data_requests WHERE number = p_request FOR UPDATE;
    IF NOT FOUND OR v_request.outcome IS NOT NULL OR v_request.kind IS DISTINCT FROM
        (CASE p_action WHEN 'OPRESTE' THEN 'NOTIFICATION_OBJECTION' WHEN 'REIA' THEN 'NOTIFICATION_RESUME' END) THEN
        RAISE EXCEPTION 'Cererea % nu este deschisă pentru această acțiune. Nu s-a schimbat nimic.', p_request;
    END IF;
    v_excluded := EXISTS (SELECT 1 FROM private.notification_objections WHERE recipient = p_profile);
    IF p_action = 'REIA' AND NOT v_excluded THEN
        RAISE EXCEPTION 'Contul nu este pe lista de excludere. Nu s-a schimbat nimic.';
    END IF;
    IF p_action = 'REIA' AND EXISTS (SELECT 1 FROM private.push_events event
        WHERE inbox_checked_at IS NULL AND cancelled_at IS NULL AND not_before <= now() AND expires_at > now()
          AND source_type IN ('course_announcement', 'club_announcement', 'attendance', 'feedback_round')
          AND private.push_message(event, p_profile) IS NOT NULL) THEN
        RAISE EXCEPTION 'O notificare mai veche nu este încă prelucrată. Se rulează din nou peste un minut. Nu s-a schimbat nimic.';
    END IF;

    IF p_apply AND p_action = 'OPRESTE' THEN
        PERFORM private.apply_history_objection(p_profile);
    ELSIF p_apply THEN
        DELETE FROM private.notification_objections WHERE recipient = p_profile;
    END IF;
    SELECT count(*) INTO v_notifications FROM private.notification_inbox WHERE recipient = p_profile;
    SELECT count(*) INTO v_browsers FROM public.push_devices
        WHERE user_id = p_profile AND platform = 'web' AND revoked_at IS NULL;
    IF to_regclass('private.mcp_inbox_grants') IS NOT NULL THEN
        EXECUTE 'SELECT count(*) FROM private.mcp_inbox_grants WHERE profile_id = $1' INTO v_assistants USING p_profile;
    END IF;
    IF (p_apply OR p_action = 'REIA') AND v_notifications + v_browsers + v_assistants > 0 THEN
        RAISE EXCEPTION 'Contul mai are % notificări, % browsere și % permisiuni pentru asistenți. Nu s-a schimbat nimic.',
            v_notifications, v_browsers, v_assistants;
    END IF;
    IF p_apply THEN
        UPDATE private.data_requests SET answered_on = (now() AT TIME ZONE 'Europe/Bucharest')::DATE, outcome = 'ADMITTED',
                approved_by = 'OWNER', approved_on = (now() AT TIME ZONE 'Europe/Bucharest')::DATE
            WHERE number = p_request;
    END IF;
    RETURN jsonb_build_object('applied', p_apply, 'request', p_request,
        'excluded', EXISTS (SELECT 1 FROM private.notification_objections WHERE recipient = p_profile),
        'notifications', v_notifications, 'browsers', v_browsers, 'assistants', v_assistants);
END;
$$;

SELECT pg_temp.notification_history(0, 'PROFILE_ID', 'ACTIUNE', false) AS result;

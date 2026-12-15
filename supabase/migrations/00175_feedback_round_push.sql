-- Parent feedback for camps and courses, PR 2 (parent side): one push when a feedback round opens.
-- Number 00175: 00172 belongs to an open PR and 00174 is reserved for the admin feedback list.
-- Spec: docs/superpowers/specs/2026-12-15-camp-course-feedback.md ("Notifications", owner decision 4:
-- push and in-app card only, no email). Builds on 00057 (push outbox), 00110 (web push) and 00173
-- (feedback_rounds).
--
-- Design
--   A trigger AFTER INSERT on public.feedback_rounds adds one private.push_events row
--   (source_type 'feedback_round', source_id = round id) for every round, whichever path created it
--   (the daily job private.open_due_feedback_rounds() for camps and courses, or a manual insert).
--   This was chosen over replacing the 00173 job: the job stays untouched, every creation path is
--   covered, and it is the pattern the outbox already uses (capture_push_event triggers).
--   Dedupe: the job inserts with ON CONFLICT DO NOTHING, so a round that already exists fires no
--   trigger; the outbox unique index push_events_initial_idx (source_type, source_id) also makes a
--   second event for the same round impossible. One push per round, no reminder (spec).
--   Quiet hours: the outbox has none, and the daily job runs at 00:15/01:15 Bucharest. The event is
--   held (not_before) until 10:00 Bucharest when the round opens between 20:00 and 10:00, and it
--   expires 24 hours later or when the round closes, whichever comes first.
--   Preferences: deliveries go only to current devices of parents who opted in
--   (private.push_device_current, push_preferences.enabled); turning push off revokes the devices.
--   Recheck at send time (private.push_message): the round must belong to the receiving parent, be
--   open, not dismissed ("Nu acum"), not answered, and the parent must still be enrolled. A round
--   answered or dismissed before the push leaves is skipped (NO_LONGER_ELIGIBLE).
--   Payload: kind 'feedback', entityId = round id, path '/account/pareri/<round id>' (the parent
--   form). The Edge sender, the service worker, the web app and the Android app accept this kind
--   only with that exact path. The body names the offer, as the spec asks ("Cum a fost tabăra
--   {nume}? Spune-ne în 1 minut."); it never names a child. The name is cut to 60 characters so the
--   body stays within the 200 UTF-16 units that dispatch-push accepts, even for emoji. Android shows
--   its own fixed text.
-- No email. No change to public tables or RPCs, so src/lib/database.types.ts does not change.

ALTER TABLE private.push_events DROP CONSTRAINT push_events_source_type_check;
ALTER TABLE private.push_events ADD CONSTRAINT push_events_source_type_check
    CHECK (source_type IN ('course_announcement', 'club_announcement', 'attendance', 'course', 'camp', 'feedback_round'));

CREATE FUNCTION private.feedback_push_message(p_event private.push_events, p_user UUID) RETURNS JSONB
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
DECLARE v_round public.feedback_rounds; v_title TEXT;
BEGIN
    SELECT * INTO v_round FROM public.feedback_rounds r
     WHERE r.id = p_event.source_id AND r.parent_id = p_user
       AND r.opens_at <= now() AND r.closes_at > now() AND r.dismissed_at IS NULL
       AND NOT EXISTS (SELECT 1 FROM public.feedback_answers a WHERE a.round_id = r.id);
    IF NOT FOUND OR NOT private.feedback_parent_enrolled(p_user, v_round.offer_kind, coalesce(v_round.camp_id, v_round.course_id)) THEN
        RETURN NULL;
    END IF;
    IF v_round.offer_kind = 'CAMP' THEN
        SELECT c.title INTO v_title FROM public.camps c WHERE c.id = v_round.camp_id;
    ELSE
        SELECT co.name INTO v_title FROM public.courses co WHERE co.id = v_round.course_id;
    END IF;
    v_title := left(btrim(coalesce(v_title, '')), 60);
    RETURN jsonb_build_object('eventId', p_event.id::TEXT, 'kind', 'feedback', 'entityId', v_round.id::TEXT,
        'path', '/account/pareri/' || v_round.id::TEXT,
        'title', 'Spune-ne părerea',
        'body', CASE WHEN v_round.offer_kind = 'CAMP'
            THEN CASE WHEN v_title = '' THEN 'Cum a fost tabăra?' ELSE 'Cum a fost tabăra ' || v_title || '?' END
            ELSE CASE WHEN v_title = '' THEN 'Cum merge cursul?' ELSE 'Cum merge cursul ' || v_title || '?' END
        END || ' Spune-ne în 1 minut.',
        'expiresAt', floor(extract(epoch FROM p_event.expires_at) * 1000)::BIGINT::TEXT);
END;
$$;

CREATE OR REPLACE FUNCTION private.push_message(p_event private.push_events, p_user UUID) RETURNS JSONB
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
DECLARE v_course UUID; v_club UUID; v_child UUID; v_kind TEXT; v_path TEXT; v_entity UUID;
    v_audience TEXT; v_audience_id UUID; v_slug TEXT; v_found BOOLEAN := false;
BEGIN
    IF p_event.cancelled_at IS NOT NULL OR p_event.not_before > now() OR p_event.expires_at <= now() THEN RETURN NULL; END IF;
    IF p_event.source_type = 'feedback_round' THEN
        RETURN private.feedback_push_message(p_event, p_user);
    END IF;
    IF p_event.source_type = 'course_announcement' THEN
        SELECT course_id INTO v_course FROM public.course_announcements WHERE id = p_event.source_id AND created_at <= now();
        v_found := FOUND; v_kind := 'announcement'; v_path := '/account/announcements'; v_entity := p_event.source_id;
    ELSIF p_event.source_type = 'club_announcement' THEN
        SELECT club_id, audience_kind, audience_id INTO v_club, v_audience, v_audience_id
        FROM public.club_announcements WHERE id = p_event.source_id AND is_active
          AND (publish_at IS NULL OR publish_at <= now()) AND (expires_at IS NULL OR expires_at > now());
        v_found := FOUND; v_kind := 'announcement'; v_path := '/account/announcements'; v_entity := p_event.source_id;
        IF v_found AND v_audience <> 'CLUB' AND public.audience_club_id(v_audience, v_audience_id) IS DISTINCT FROM v_club THEN RETURN NULL; END IF;
    ELSIF p_event.source_type = 'attendance' THEN
        SELECT a.child_id, o.course_id INTO v_child, v_course FROM public.attendance a
        JOIN public.course_occurrences o ON o.id = a.occurrence_id
        WHERE a.id = p_event.source_id AND a.status = p_event.context->>'status';
        v_found := FOUND; v_kind := 'attendance'; v_path := '/account/attendance'; v_entity := p_event.source_id;
    ELSIF p_event.source_type = 'course' THEN
        SELECT club_id INTO v_club FROM public.courses WHERE id = p_event.source_id AND active
          AND club_id = (p_event.context->>'clubId')::UUID;
        v_found := FOUND; v_kind := 'course'; v_path := '/cursuri/' || p_event.source_id::TEXT; v_entity := p_event.source_id;
    ELSIF p_event.source_type = 'camp' THEN
        SELECT club_id, slug INTO v_club, v_slug FROM public.camps WHERE id = p_event.source_id
          AND club_id = (p_event.context->>'clubId')::UUID AND period_end >= (now() AT TIME ZONE 'Europe/Bucharest')::DATE;
        v_found := FOUND; v_kind := 'camp'; v_path := CASE WHEN length(v_slug) > 2000 THEN '/tabere' ELSE '/tabere/' || v_slug END; v_entity := p_event.source_id;
        IF v_slug IS NULL OR v_slug !~ '^[a-z0-9-]{3,}$' THEN RETURN NULL; END IF;
    END IF;
    IF NOT v_found OR NOT EXISTS (
        SELECT FROM public.enrollments e JOIN public.children ch ON ch.id = e.child_id
        WHERE ch.parent_id = p_user AND e.status = 'ACTIVE'
          AND (v_child IS NULL OR ch.id = v_child)
          AND CASE WHEN v_course IS NOT NULL THEN e.kind = 'COURSE' AND e.entity_id = v_course
              ELSE v_club IS NOT NULL AND public.audience_club_id(e.kind, e.entity_id) = v_club
                  AND (v_audience IS NULL OR v_audience = 'CLUB' OR (e.kind = v_audience AND e.entity_id = v_audience_id)) END
    ) THEN RETURN NULL; END IF;
    RETURN jsonb_build_object('eventId', p_event.id::TEXT, 'kind', v_kind, 'entityId', v_entity::TEXT, 'path', v_path,
        'title', CASE v_kind WHEN 'announcement' THEN 'Anunț nou' WHEN 'attendance' THEN 'Prezență actualizată'
            WHEN 'course' THEN 'Curs nou' ELSE 'Tabără nouă' END,
        'body', CASE v_kind WHEN 'announcement' THEN 'Ai un anunț nou în Motion. Deschide aplicația pentru detalii.'
            WHEN 'attendance' THEN 'Prezența a fost actualizată. Deschide aplicația pentru detalii.'
            WHEN 'course' THEN 'Clubul a adăugat un curs. Deschide aplicația pentru detalii.'
            ELSE 'Clubul a adăugat o tabără. Deschide aplicația pentru detalii.' END,
        'expiresAt', floor(extract(epoch FROM p_event.expires_at) * 1000)::BIGINT::TEXT);
END;
$$;

CREATE FUNCTION private.capture_feedback_round_push() RETURNS TRIGGER
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
    v_base TIMESTAMPTZ := greatest(NEW.opens_at, now());
    v_local TIMESTAMP := v_base AT TIME ZONE 'Europe/Bucharest';
    v_due TIMESTAMPTZ := v_base;
    v_expiry TIMESTAMPTZ;
BEGIN
    IF v_local::TIME < TIME '10:00' THEN
        v_due := (v_local::DATE + TIME '10:00') AT TIME ZONE 'Europe/Bucharest';
    ELSIF v_local::TIME >= TIME '20:00' THEN
        v_due := (v_local::DATE + 1 + TIME '10:00') AT TIME ZONE 'Europe/Bucharest';
    END IF;
    v_expiry := least(v_due + INTERVAL '24 hours', NEW.closes_at);
    IF v_expiry <= v_due THEN RETURN NULL; END IF;
    INSERT INTO private.push_events (source_type, source_id, not_before, expires_at)
    VALUES ('feedback_round', NEW.id, v_due, v_expiry)
    ON CONFLICT DO NOTHING;
    RETURN NULL;
END;
$$;

CREATE TRIGGER capture_feedback_round_push
    AFTER INSERT ON public.feedback_rounds
    FOR EACH ROW EXECUTE FUNCTION private.capture_feedback_round_push();

REVOKE ALL ON FUNCTION private.feedback_push_message(private.push_events, UUID),
    private.push_message(private.push_events, UUID),
    private.capture_feedback_round_push()
    FROM PUBLIC, anon, authenticated, service_role;

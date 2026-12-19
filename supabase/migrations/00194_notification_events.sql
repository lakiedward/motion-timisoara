-- Reuse the eligibility rules of the existing outbox even without a device.
ALTER TABLE private.push_events ADD COLUMN inbox_checked_at timestamptz;
CREATE FUNCTION private.import_notifications() RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE ev private.push_events;
BEGIN
 FOR ev IN SELECT * FROM private.push_events
   WHERE source_type IN ('course_announcement','club_announcement','attendance','feedback_round')
     AND inbox_checked_at IS NULL AND cancelled_at IS NULL AND not_before<=now()
     AND expires_at>now() ORDER BY not_before,id LIMIT 50 FOR UPDATE SKIP LOCKED LOOP
   INSERT INTO private.notification_inbox(recipient,audience,kind,event_key)
   SELECT p.id,p.role,m.data->>'kind',ev.id::text FROM public.profiles p
   CROSS JOIN LATERAL (SELECT private.push_message(ev,p.id) AS data OFFSET 0) m
   WHERE p.role='PARENT' AND p.enabled AND p.deleted_at IS NULL AND m.data IS NOT NULL
   ON CONFLICT DO NOTHING;
   UPDATE private.push_events SET inbox_checked_at=now() WHERE id=ev.id;
 END LOOP;
END $$;
SELECT cron.schedule('notification-import','* * * * *','SELECT private.import_notifications()');

CREATE OR REPLACE FUNCTION private.notification_path(r text,k text) RETURNS text
LANGUAGE sql IMMUTABLE SET search_path = '' AS $$
 SELECT CASE
   WHEN r='ADMIN' AND k='club_approval' THEN '/admin/clubs'
   WHEN r='COACH' AND k='review' THEN '/coach/pareri'
   WHEN r='COACH' THEN '/coach'
   WHEN r='CLUB' AND k='coach_change' THEN '/club/coaches'
   WHEN r='CLUB' THEN '/club'
   WHEN r='PARENT' AND k='announcement' THEN '/account/announcements'
   WHEN r='PARENT' AND k='attendance' THEN '/account/attendance'
   WHEN r='PARENT' AND k='camp' THEN '/tabere'
   WHEN r='PARENT' AND k='course' THEN '/cursuri'
   WHEN r='PARENT' AND k='feedback' THEN '/account'
   WHEN r='PARENT' THEN '/account/enrollments'
   ELSE '/account/notifications' END
$$;

CREATE FUNCTION private.notify_organizers(offer text, entity uuid, k text, event text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE coach uuid; club uuid;
BEGIN
 CASE offer
 WHEN 'COURSE' THEN SELECT coach_id,club_id INTO coach,club FROM public.courses WHERE id=entity;
 WHEN 'ACTIVITY' THEN SELECT coach_id,club_id INTO coach,club FROM public.activities WHERE id=entity;
 WHEN 'CAMP' THEN
   SELECT coach_id,club_id INTO coach,club FROM public.camps WHERE id=entity;
   PERFORM private.notify_account(p.user_id,'COACH',k,event)
   FROM public.camp_coaches cc JOIN public.coach_profiles p ON p.id=cc.coach_profile_id
   WHERE cc.camp_id=entity AND cc.status='accepted';
 WHEN 'COMPETITION' THEN SELECT coach_id,club_id INTO coach,club FROM public.competitions WHERE id=entity;
 ELSE RETURN;
 END CASE;
 IF offer<>'CAMP' OR club IS NULL THEN
   PERFORM private.notify_account(coach,'COACH',k,event);
 END IF;
 IF k IN ('enrollment','withdrawal') THEN
   PERFORM private.notify_account(c.owner_user_id,p.role,k,event)
   FROM public.clubs c JOIN public.profiles p ON p.id=c.owner_user_id WHERE c.id=club;
 END IF;
END $$;

CREATE FUNCTION private.capture_enrollment_notice() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE parent uuid; k text; event text:=NEW.id::text||':'||txid_current()::text;
BEGIN
 SELECT parent_id INTO parent FROM public.children WHERE id=NEW.child_id;
 parent:=coalesce(parent,NEW.adult_profile_id);
 IF TG_OP='INSERT' OR OLD.status IS DISTINCT FROM NEW.status THEN
   IF NEW.status='ACTIVE' THEN k:='enrollment';
   ELSIF NEW.status='CANCELLED' AND OLD.status='ACTIVE' THEN k:='cancellation';
   ELSE RETURN NEW; END IF;
   PERFORM private.notify_account(parent,'PARENT',k,event);
   PERFORM private.notify_organizers(NEW.kind,NEW.entity_id,
     CASE WHEN k='cancellation' THEN 'withdrawal' ELSE k END,event);
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER inbox_enrollment AFTER INSERT OR UPDATE OF status ON public.enrollments
FOR EACH ROW EXECUTE FUNCTION private.capture_enrollment_notice();

CREATE FUNCTION private.capture_session_notice() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE eid uuid; delta int; left_now int; today date:=public.bucharest_date(now());
BEGIN
 IF TG_TABLE_NAME='enrollments' THEN
    eid:=NEW.id; delta:=OLD.remaining_sessions-NEW.remaining_sessions;
 ELSE
    eid:=NEW.enrollment_id; delta:=NEW.sessions_used-OLD.sessions_used;
    IF today NOT BETWEEN NEW.valid_from AND NEW.valid_until THEN RETURN NEW; END IF;
 END IF;
 IF delta<=0 THEN RETURN NEW; END IF;
 left_now:=public.course_sessions_available(eid,today);
 IF left_now BETWEEN 1 AND 2 AND left_now+delta>2 THEN
    PERFORM private.notify_account(coalesce(ch.parent_id,e.adult_profile_id),'PARENT','low_sessions',eid::text||':'||txid_current()::text)
    FROM public.enrollments e LEFT JOIN public.children ch ON ch.id=e.child_id
    WHERE e.id=eid AND e.kind='COURSE' AND e.status='ACTIVE';
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER inbox_balance AFTER UPDATE OF remaining_sessions ON public.enrollments
FOR EACH ROW EXECUTE FUNCTION private.capture_session_notice();
CREATE TRIGGER inbox_month AFTER UPDATE OF sessions_used ON public.enrollment_monthly_packages
FOR EACH ROW EXECUTE FUNCTION private.capture_session_notice();

CREATE FUNCTION private.capture_payment_notice() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE k text;
BEGIN
 IF NEW.amount<=0 THEN RETURN NEW; END IF;
 IF NEW.status IN ('REFUNDED','PARTIAL') AND
    (TG_OP='INSERT' OR NEW.amount_refunded>OLD.amount_refunded) THEN k:='refund';
 ELSIF NEW.status='SUCCEEDED' AND (TG_OP='INSERT' OR OLD.status IN ('PENDING','FAILED')) THEN k:='payment';
 ELSE RETURN NEW; END IF;
 PERFORM private.notify_account(coalesce(ch.parent_id,e.adult_profile_id),'PARENT',k,NEW.id::text||':'||txid_current()::text)
 FROM public.enrollments e LEFT JOIN public.children ch ON ch.id=e.child_id WHERE e.id=NEW.enrollment_id;
 RETURN NEW;
END $$;
CREATE TRIGGER inbox_payment AFTER INSERT OR UPDATE OF status,amount_refunded ON public.payments
FOR EACH ROW EXECUTE FUNCTION private.capture_payment_notice();

CREATE FUNCTION private.capture_schedule_notice() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE offer text; entity uuid; batch uuid:=gen_random_uuid();
BEGIN
 IF TG_TABLE_NAME='course_occurrences' THEN
   offer:='COURSE'; entity:=coalesce(NEW.course_id,OLD.course_id);
   IF TG_OP='UPDATE' AND (NEW.starts_at,NEW.ends_at) IS NOT DISTINCT FROM (OLD.starts_at,OLD.ends_at) THEN RETURN NULL; END IF;
   IF greatest(NEW.ends_at,OLD.ends_at)<now() THEN RETURN NULL; END IF;
 ELSIF TG_TABLE_NAME='activities' THEN offer:='ACTIVITY'; entity:=NEW.id;
 ELSE offer:='CAMP'; entity:=NEW.id; END IF;
 -- The editor inserts new slots then deletes old ones in a second request.
 -- Only group unread edits for the same offer and recipient within one minute.
 PERFORM pg_advisory_xact_lock(hashtextextended('schedule:'||entity::text,0));
 PERFORM private.notify_account(coalesce(ch.parent_id,e.adult_profile_id),'PARENT','schedule',entity::text||':'||batch::text)
 FROM public.enrollments e LEFT JOIN public.children ch ON ch.id=e.child_id
 WHERE e.kind=offer AND e.entity_id=entity AND e.status='ACTIVE'
   AND NOT EXISTS (SELECT FROM private.notification_inbox n
      WHERE n.recipient=coalesce(ch.parent_id,e.adult_profile_id) AND n.audience='PARENT'
        AND n.kind='schedule' AND n.read_at IS NULL AND n.event_key LIKE entity::text||':%'
        AND n.created_at>now()-interval '1 minute');
 RETURN NULL;
END $$;
CREATE TRIGGER inbox_course AFTER INSERT OR DELETE OR UPDATE OF starts_at,ends_at ON public.course_occurrences
FOR EACH ROW EXECUTE FUNCTION private.capture_schedule_notice();
CREATE TRIGGER inbox_activity AFTER UPDATE ON public.activities FOR EACH ROW
WHEN ((NEW.activity_date,NEW.start_time,NEW.end_time) IS DISTINCT FROM (OLD.activity_date,OLD.start_time,OLD.end_time))
EXECUTE FUNCTION private.capture_schedule_notice();
CREATE TRIGGER inbox_camp AFTER UPDATE ON public.camps FOR EACH ROW
WHEN ((NEW.period_start,NEW.period_end) IS DISTINCT FROM (OLD.period_start,OLD.period_end))
EXECUTE FUNCTION private.capture_schedule_notice();

CREATE FUNCTION private.capture_club_notice() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE club uuid;
BEGIN
 IF TG_TABLE_NAME='clubs' THEN
   IF NEW.approved_at IS NULL AND NEW.rejected_at IS NULL AND
     (TG_OP='INSERT' OR OLD.rejected_at IS NOT NULL OR OLD.approved_at IS NOT NULL) THEN
     PERFORM private.notify_account(id,'ADMIN','club_approval',NEW.id::text||':'||txid_current()::text)
     FROM public.profiles WHERE role='ADMIN';
   END IF;
 ELSE
   IF TG_OP='UPDATE' AND NEW.is_head IS NOT DISTINCT FROM OLD.is_head THEN RETURN NULL; END IF;
   club:=coalesce(NEW.club_id,OLD.club_id);
   PERFORM private.notify_account(c.owner_user_id,p.role,'coach_change',
     club::text||':'||coalesce(NEW.coach_profile_id,OLD.coach_profile_id)::text||':'||txid_current()::text)
   FROM public.clubs c JOIN public.profiles p ON p.id=c.owner_user_id WHERE c.id=club;
 END IF;
 RETURN NULL;
END $$;
CREATE TRIGGER inbox_club AFTER INSERT OR UPDATE OF approved_at,rejected_at ON public.clubs
FOR EACH ROW EXECUTE FUNCTION private.capture_club_notice();
CREATE TRIGGER inbox_coach AFTER INSERT OR DELETE OR UPDATE OF is_head ON public.club_coaches
FOR EACH ROW EXECUTE FUNCTION private.capture_club_notice();

CREATE FUNCTION private.capture_review_notice() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
 PERFORM private.notify_organizers(offer_kind,coalesce(course_id,camp_id),'review',NEW.id::text)
 FROM public.feedback_rounds WHERE id=NEW.round_id;
 RETURN NEW;
END $$;
CREATE TRIGGER inbox_review AFTER INSERT ON public.feedback_answers
FOR EACH ROW EXECUTE FUNCTION private.capture_review_notice();
REVOKE ALL ON FUNCTION private.import_notifications(),private.notify_organizers(text,uuid,text,text),
 private.capture_enrollment_notice(),private.capture_session_notice(),private.capture_payment_notice(),
 private.capture_schedule_notice(),private.capture_club_notice(),private.capture_review_notice()
FROM PUBLIC,anon,authenticated,service_role;

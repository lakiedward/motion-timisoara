-- Upgrades from the original 00194. Apply after 00197 with dispatch and import paused.
-- Clean installs use the same allowlist from the first scheduled import.
CREATE OR REPLACE FUNCTION private.import_notifications() RETURNS void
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

-- Only these parent kinds represent new offers. Their source events may have expired.
-- inbox_web_delete (00195) removes only the derived inbox events, cascading to deliveries.
DELETE FROM private.notification_inbox WHERE audience='PARENT' AND kind IN ('course','camp')
 AND event_key ~ '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$';

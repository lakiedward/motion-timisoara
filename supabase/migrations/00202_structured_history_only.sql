-- Pause and drain import and dispatch before upgrading. Keep Android source events.
CREATE OR REPLACE FUNCTION private.import_notifications() RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE ev private.push_events;
BEGIN
 FOR ev IN SELECT * FROM private.push_events
   WHERE source_type IN ('attendance','feedback_round')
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

-- UUID event keys identify imported parent notices even after source expiry.
-- inbox_web_delete (00195) cascades through inbox events to their delivery leases.
DELETE FROM private.notification_inbox WHERE audience='PARENT' AND kind='announcement'
 AND event_key ~ '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$';

-- Remove any direct web jobs left by older dispatchers, never the shared source.
DELETE FROM private.push_deliveries l USING public.push_devices d, private.push_events e
 WHERE l.binding_id=d.id AND d.platform='web' AND l.event_id=e.id
 AND e.source_type IN ('course_announcement','club_announcement') AND l.state IN ('pending','sending');

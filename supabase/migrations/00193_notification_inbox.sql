-- Service history is independent of permission to send a device notification.
CREATE TABLE private.notification_inbox (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    recipient UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
    audience TEXT NOT NULL,
    kind TEXT NOT NULL,
    event_key TEXT NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    read_at TIMESTAMPTZ,
    UNIQUE (recipient, audience, kind, event_key)
);
ALTER TABLE private.notification_inbox ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON private.notification_inbox FROM PUBLIC, anon, authenticated;
CREATE INDEX notification_recent ON private.notification_inbox(recipient, audience, created_at DESC, id DESC);
CREATE INDEX notification_expiry ON private.notification_inbox(created_at);

CREATE FUNCTION private.notify_account(u UUID, r TEXT, k TEXT, event TEXT)
RETURNS void LANGUAGE sql SECURITY DEFINER SET search_path = '' AS $$
    INSERT INTO private.notification_inbox(recipient,audience,kind,event_key)
    SELECT id,role,k,event FROM public.profiles
    WHERE id=u AND role=r AND enabled AND deleted_at IS NULL
    ON CONFLICT DO NOTHING
$$;

CREATE FUNCTION private.clear_notification_history() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
    DELETE FROM private.notification_inbox WHERE recipient=NEW.id;
    RETURN NEW;
END $$;
CREATE TRIGGER notification_clear AFTER UPDATE OF deleted_at, role ON public.profiles
FOR EACH ROW WHEN (NEW.deleted_at IS NOT NULL OR OLD.role IS DISTINCT FROM NEW.role)
EXECUTE FUNCTION private.clear_notification_history();

CREATE FUNCTION private.notification_role() RETURNS text
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
    SELECT role FROM public.profiles WHERE id=auth.uid() AND enabled AND deleted_at IS NULL
$$;

CREATE FUNCTION private.notification_path(r text,k text) RETURNS text
LANGUAGE sql IMMUTABLE SET search_path = '' AS $$
    SELECT CASE
        WHEN r='ADMIN' AND k='club_approval' THEN '/admin/clubs'
        WHEN r='PARENT' AND k='announcement' THEN '/account/announcements'
        WHEN r='PARENT' AND k='attendance' THEN '/account/attendance'
        WHEN r='PARENT' AND k='camp' THEN '/tabere'
        WHEN r='PARENT' AND k='course' THEN '/cursuri'
        ELSE '/account/notifications' END
$$;

CREATE FUNCTION public.list_notifications(p_offset int DEFAULT 0,p_limit int DEFAULT 30)
RETURNS TABLE(id uuid,kind text,path text,created_at timestamptz,read_at timestamptz)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
    SELECT n.id,n.kind,private.notification_path(n.audience,n.kind),n.created_at,n.read_at
    FROM private.notification_inbox n
    WHERE recipient=auth.uid() AND audience=private.notification_role()
      AND n.created_at > now()-interval '30 days'
    ORDER BY n.created_at DESC,n.id DESC LIMIT greatest(1,least(100,p_limit)) OFFSET greatest(0,p_offset)
$$;

CREATE FUNCTION public.notification_unread_count() RETURNS bigint
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
    SELECT count(*) FROM private.notification_inbox
    WHERE recipient=auth.uid() AND audience=private.notification_role()
      AND read_at IS NULL AND created_at > now()-interval '30 days'
$$;

CREATE FUNCTION public.mark_notifications_read(p_id uuid,p_all boolean DEFAULT false) RETURNS void
LANGUAGE sql SECURITY DEFINER SET search_path = '' AS $$
    UPDATE private.notification_inbox SET read_at=now()
    WHERE recipient=auth.uid() AND audience=private.notification_role()
      AND ((p_all AND p_id IS NULL) OR id=p_id)
      AND read_at IS NULL AND created_at > now()-interval '30 days'
$$;

REVOKE ALL ON FUNCTION private.notify_account(uuid,text,text,text),private.clear_notification_history(),
    private.notification_role(),private.notification_path(text,text),
    public.list_notifications(int,int), public.notification_unread_count(),
    public.mark_notifications_read(uuid,boolean) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.list_notifications(int,int), public.notification_unread_count(),
    public.mark_notifications_read(uuid,boolean) TO authenticated;
SELECT cron.schedule('notification-expiry','17 * * * *',
    $job$DELETE FROM private.notification_inbox WHERE created_at <= now()-interval '30 days'$job$);

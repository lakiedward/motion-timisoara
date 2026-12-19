BEGIN;
SET LOCAL lock_timeout = '5s';
DROP TRIGGER mcp_inbox_reset ON public.profiles;
DROP TRIGGER mcp_inbox_objection ON private.notification_objections;

CREATE OR REPLACE FUNCTION public.list_notifications(p_offset int DEFAULT 0,p_limit int DEFAULT 30)
RETURNS TABLE(id uuid,kind text,path text,created_at timestamptz,read_at timestamptz)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
    SELECT n.id,n.kind,private.notification_path(n.audience,n.kind),n.created_at,n.read_at
    FROM private.notification_inbox n
    WHERE recipient=auth.uid() AND audience=private.notification_role()
      AND NOT coalesce(auth.jwt() ? 'client_id', false)
      AND n.created_at > now()-interval '30 days'
    ORDER BY n.created_at DESC,n.id DESC LIMIT greatest(1,least(100,p_limit)) OFFSET greatest(0,p_offset)
$$;

CREATE OR REPLACE FUNCTION public.notification_unread_count() RETURNS bigint
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
    SELECT count(*) FROM private.notification_inbox
    WHERE recipient=auth.uid() AND audience=private.notification_role()
      AND NOT coalesce(auth.jwt() ? 'client_id', false)
      AND read_at IS NULL AND created_at > now()-interval '30 days'
$$;

CREATE OR REPLACE FUNCTION public.mark_notifications_read(p_id uuid,p_all boolean DEFAULT false) RETURNS void
LANGUAGE sql SECURITY DEFINER SET search_path = '' AS $$
    UPDATE private.notification_inbox SET read_at=now()
    WHERE recipient=auth.uid() AND audience=private.notification_role()
      AND NOT coalesce(auth.jwt() ? 'client_id', false)
      AND ((p_all AND p_id IS NULL) OR id=p_id)
      AND read_at IS NULL AND created_at > now()-interval '30 days'
$$;

SELECT cron.alter_job(jobid, command := replace(command, '; SELECT private.expire_mcp_inbox_grants()', ''))
    FROM cron.job WHERE jobname = 'notification-expiry';
DROP FUNCTION public.mcp_inbox_access(uuid, timestamptz), public.set_mcp_inbox_access(uuid, timestamptz, boolean),
    public.mcp_inbox_authorized(text);
DROP FUNCTION private.inbox_audience(), private.mcp_inbox_allowed(uuid, timestamptz, text),
    private.clear_mcp_inbox_access(), private.expire_mcp_inbox_grants();
DROP TABLE private.mcp_inbox_grants;
DELETE FROM supabase_migrations.schema_migrations WHERE name = 'mcp_inbox_access';
NOTIFY pgrst, 'reload schema';
COMMIT;

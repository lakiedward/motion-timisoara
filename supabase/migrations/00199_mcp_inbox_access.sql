-- Inbox is a separate, opt-in capability, including for existing OAuth clients.
-- No data backfill. Supabase Auth owns oauth_consents. Never alter it.
CREATE TABLE private.mcp_inbox_grants (
  profile_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  client_id uuid NOT NULL,
  consent_id uuid NOT NULL,
  granted_at timestamptz NOT NULL,
  audience text NOT NULL CHECK (audience IN ('COACH','CLUB')),
  authorized_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (profile_id, client_id)
);
ALTER TABLE private.mcp_inbox_grants ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON private.mcp_inbox_grants FROM PUBLIC, anon, authenticated, service_role;

CREATE FUNCTION private.clear_mcp_inbox_access() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF TG_TABLE_NAME = 'profiles' THEN
    DELETE FROM private.mcp_inbox_grants WHERE profile_id=NEW.id;
  ELSE
    DELETE FROM private.mcp_inbox_grants WHERE profile_id=NEW.recipient;
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION private.clear_mcp_inbox_access() FROM PUBLIC, anon, authenticated, service_role;
CREATE TRIGGER mcp_inbox_reset AFTER UPDATE OF role,deleted_at,enabled ON public.profiles
FOR EACH ROW WHEN (OLD.role IS DISTINCT FROM NEW.role OR NEW.deleted_at IS NOT NULL OR NOT NEW.enabled)
EXECUTE FUNCTION private.clear_mcp_inbox_access();
CREATE TRIGGER mcp_inbox_objection AFTER INSERT ON private.notification_objections
FOR EACH ROW EXECUTE FUNCTION private.clear_mcp_inbox_access();

-- Read the active grant on every use. A renewed grant cannot inherit an old approval.
CREATE FUNCTION private.mcp_inbox_allowed(client uuid, stamp timestamptz, audience_role text)
RETURNS boolean LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  RETURN EXISTS (
    SELECT FROM private.mcp_inbox_grants g
    JOIN auth.oauth_consents c ON c.id=g.consent_id AND c.user_id=g.profile_id
      AND c.client_id=g.client_id AND c.granted_at=g.granted_at AND c.revoked_at IS NULL
    WHERE g.profile_id=auth.uid() AND g.client_id=client
      AND CASE WHEN stamp IS NOT NULL THEN g.granted_at=stamp
        ELSE EXISTS (
          SELECT FROM auth.sessions s
          WHERE s.id=(auth.jwt()->>'session_id')::uuid AND s.user_id=g.profile_id
            AND s.oauth_client_id=g.client_id AND s.created_at>=g.granted_at
            AND (s.not_after IS NULL OR s.not_after>now())
        )
      END
      AND g.audience=audience_role AND g.audience=private.notification_role()
      AND NOT EXISTS (SELECT FROM private.notification_objections WHERE recipient=g.profile_id)
  );
END $$;
REVOKE ALL ON FUNCTION private.mcp_inbox_allowed(uuid,timestamptz,text) FROM PUBLIC, anon, authenticated, service_role;

-- Only the first-party session can manage the grant from Connected assistants.
CREATE FUNCTION public.mcp_inbox_access(p_client_id uuid,p_granted_at timestamptz)
RETURNS boolean LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF auth.jwt() ? 'client_id' OR p_granted_at IS NULL THEN RETURN false; END IF;
  RETURN private.mcp_inbox_allowed(p_client_id,p_granted_at,private.notification_role());
END $$;

CREATE FUNCTION public.set_mcp_inbox_access(p_client_id uuid,p_granted_at timestamptz,p_enabled boolean)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  actor uuid := auth.uid();
  audience_role text;
  consent uuid;
BEGIN
  IF auth.jwt() ? 'client_id' OR actor IS NULL OR p_enabled IS NULL OR p_granted_at IS NULL THEN
    RAISE insufficient_privilege;
  END IF;
  SELECT role INTO audience_role FROM public.profiles
    WHERE id=actor AND enabled AND deleted_at IS NULL AND role IN ('COACH','CLUB') FOR UPDATE;
  IF NOT FOUND THEN RAISE insufficient_privilege; END IF;
  SELECT id INTO consent FROM auth.oauth_consents
    WHERE user_id=actor AND client_id=p_client_id AND granted_at=p_granted_at AND revoked_at IS NULL;
  IF NOT FOUND THEN RAISE insufficient_privilege; END IF;
  IF NOT p_enabled THEN
    DELETE FROM private.mcp_inbox_grants WHERE profile_id=actor AND client_id=p_client_id AND consent_id=consent;
    RETURN false;
  END IF;
  IF EXISTS (SELECT FROM private.notification_objections WHERE recipient=actor) THEN
    RAISE insufficient_privilege;
  END IF;
  INSERT INTO private.mcp_inbox_grants(profile_id,client_id,consent_id,granted_at,audience)
  VALUES(actor,p_client_id,consent,p_granted_at,audience_role)
  ON CONFLICT (profile_id,client_id) DO UPDATE SET consent_id=excluded.consent_id,
    granted_at=excluded.granted_at,audience=excluded.audience,authorized_at=now();
  RETURN true;
END $$;

CREATE FUNCTION public.mcp_inbox_authorized(p_role text)
RETURNS boolean LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF NOT coalesce(auth.jwt() ? 'client_id',false) THEN RETURN false; END IF;
  RETURN private.mcp_inbox_allowed((auth.jwt()->>'client_id')::uuid,NULL,p_role);
END $$;

REVOKE ALL ON FUNCTION public.mcp_inbox_access(uuid,timestamptz),
  public.set_mcp_inbox_access(uuid,timestamptz,boolean),public.mcp_inbox_authorized(text)
  FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.mcp_inbox_access(uuid,timestamptz),
  public.set_mcp_inbox_access(uuid,timestamptz,boolean),public.mcp_inbox_authorized(text)
  TO authenticated;

-- The same RPCs also serve the first-party website. Check again in the data
-- statement so a cached tool list or a direct OAuth RPC cannot bypass withdrawal.
CREATE FUNCTION private.inbox_audience() RETURNS text
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
DECLARE r text := private.notification_role();
BEGIN
  IF auth.jwt() ? 'client_id' AND public.mcp_inbox_authorized(r) IS NOT TRUE THEN
    RAISE insufficient_privilege;
  END IF;
  RETURN r;
END $$;
REVOKE ALL ON FUNCTION private.inbox_audience() FROM PUBLIC,anon,authenticated,service_role;

CREATE OR REPLACE FUNCTION public.list_notifications(p_offset int DEFAULT 0,p_limit int DEFAULT 30)
RETURNS TABLE(id uuid,kind text,path text,created_at timestamptz,read_at timestamptz)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
    SELECT n.id,n.kind,private.notification_path(n.audience,n.kind),n.created_at,n.read_at
    FROM private.notification_inbox n
    WHERE recipient=auth.uid() AND audience=(SELECT private.inbox_audience())
      AND n.created_at > now()-interval '30 days'
    ORDER BY n.created_at DESC,n.id DESC LIMIT greatest(1,least(100,p_limit)) OFFSET greatest(0,p_offset)
$$;

CREATE OR REPLACE FUNCTION public.notification_unread_count() RETURNS bigint
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
    SELECT count(*) FROM private.notification_inbox
    WHERE recipient=auth.uid() AND audience=(SELECT private.inbox_audience())
      AND read_at IS NULL AND created_at > now()-interval '30 days'
$$;

CREATE OR REPLACE FUNCTION public.mark_notifications_read(p_id uuid,p_all boolean DEFAULT false) RETURNS void
LANGUAGE sql SECURITY DEFINER SET search_path = '' AS $$
    UPDATE private.notification_inbox SET read_at=now()
    WHERE recipient=auth.uid() AND audience=(SELECT private.inbox_audience())
      AND ((p_all AND p_id IS NULL) OR id=p_id)
      AND read_at IS NULL AND created_at > now()-interval '30 days'
$$;

-- Extend the existing hourly expiry job without moving or creating a schedule.
CREATE FUNCTION private.expire_mcp_inbox_grants() RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  DELETE FROM private.mcp_inbox_grants g WHERE NOT EXISTS (
    SELECT FROM auth.oauth_consents c WHERE c.id=g.consent_id AND c.user_id=g.profile_id
      AND c.client_id=g.client_id AND c.granted_at=g.granted_at AND c.revoked_at IS NULL
  );
END $$;
REVOKE ALL ON FUNCTION private.expire_mcp_inbox_grants() FROM PUBLIC,anon,authenticated,service_role;
DO $$
DECLARE expiry cron.job%ROWTYPE;
BEGIN
  SELECT * INTO STRICT expiry FROM cron.job WHERE jobname='notification-expiry' AND username=current_user;
  PERFORM cron.alter_job(expiry.jobid, command := expiry.command || '; SELECT private.expire_mcp_inbox_grants()');
END $$;

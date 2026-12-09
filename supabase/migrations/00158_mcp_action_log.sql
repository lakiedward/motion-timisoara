-- MCP action log (spec docs/superpowers/specs/2026-12-09-mcp-server-antrenori-cluburi.md).
--
-- The `mcp` Edge Function writes one row for every write tool an AI assistant
-- calls for a coach or club, with the caller's own JWT. The rows give the
-- account owner and the admin a trace of what the assistant changed, and the
-- function counts the caller's recent rows to stop runaway loops (60 writes per
-- 10 minutes). Reads are not logged.
--
-- Callers insert and read only their own rows; nobody updates or deletes them
-- through the API. An admin reads every row. The table holds no secrets and no
-- tool arguments, only the tool name and the id it acted on.

CREATE TABLE public.mcp_action_log (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL REFERENCES auth.users (id) ON DELETE CASCADE,
    client_id TEXT NOT NULL CHECK (length(client_id) BETWEEN 1 AND 200),
    tool TEXT NOT NULL CHECK (tool ~ '^[a-z][a-z0-9_]{0,63}$'),
    target_id UUID,
    ok BOOLEAN NOT NULL,
    error_code TEXT CHECK (error_code IS NULL OR length(error_code) <= 64),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX mcp_action_log_user_created_idx
    ON public.mcp_action_log (user_id, created_at DESC);

ALTER TABLE public.mcp_action_log ENABLE ROW LEVEL SECURITY;

CREATE POLICY mcp_action_log_insert_own ON public.mcp_action_log
    FOR INSERT TO authenticated
    WITH CHECK (user_id = (SELECT auth.uid()) AND created_at >= now() - interval '1 minute');

CREATE POLICY mcp_action_log_select_own ON public.mcp_action_log
    FOR SELECT TO authenticated
    USING (user_id = (SELECT auth.uid()) OR (SELECT public.get_my_role()) = 'ADMIN');

REVOKE ALL ON public.mcp_action_log FROM anon, authenticated;
GRANT SELECT, INSERT ON public.mcp_action_log TO authenticated;

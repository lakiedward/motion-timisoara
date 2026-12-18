import { withCors } from "../_shared/cors.ts";
import { supabaseAdmin } from "../_shared/supabase.ts";
import {
  bearerToken,
  functionInvoker,
  type ToolContext,
  userClient,
} from "../mcp/context.ts";
import { createHandler, type Session } from "./handler.ts";

export async function authenticate(
  req: Request,
): Promise<(Session & ToolContext) | null> {
  const token = bearerToken(req);
  if (!token) return null;
  const db = userClient(token);
  const { data, error } = await db.auth.getUser(token);
  if (error || !data.user) return null;
  const userId = data.user.id;
  const verified = await db.auth.getClaims(token);
  const claims = verified.data?.claims;
  if (
    verified.error || !claims || claims.sub !== userId || claims.client_id ||
    claims.role !== "authenticated"
  ) return null;
  const { data: p, error: profileError } = await db.from("profiles").select(
    "role,enabled,deleted_at",
  ).eq("id", userId).single();
  if (
    profileError || !p?.enabled || p.deleted_at ||
    !["COACH", "CLUB"].includes(p.role)
  ) return null;
  const { data: clubs, error: clubError } = await db.rpc("my_club");
  if (clubError) return null;
  const club = clubs?.[0];
  if (p.role === "CLUB" && (!club?.approved_at || !club.id)) return null;
  const clubId = p.role === "CLUB" ? club.id : null;
  const payer = clubId ?? userId;
  return {
    userId,
    payer,
    role: p.role,
    clubId,
    ownedClubId: clubId ? null : club?.id ?? null,
    clubPending: !!club && !club.approved_at,
    clientId: "moti-agent",
    name: "",
    email: "",
    db,
    invoke: functionInvoker(db),
    now: () => new Date(),
    siteUrl: Deno.env.get("MOTION_SITE_URL") ?? "https://motionromania.ro",
    async state(op, payload) {
      const { data, error } = await supabaseAdmin.rpc("moti_agent_state", {
        p_actor: userId,
        p_payer: payer,
        p_op: op,
        p_data: payload,
      });
      if (error?.code === "42501") return { error: "DENIED" };
      if (error || !data) throw Error("State unavailable");
      return data;
    },
  };
}
// Adapter wiring is intentionally separate from this dormant pilot.
Deno.serve(
  withCors(createHandler({
    enabled: () => Deno.env.get("MOTI_AGENT_ENABLED") === "true",
    authenticate,
  })),
);

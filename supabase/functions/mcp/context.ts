import { createClient, type SupabaseClient } from "npm:@supabase/supabase-js@2.108.2";
import { ToolError } from "./lib/errors.ts";

export type Role = "COACH" | "CLUB";

export type Caller = {
  userId: string;
  clientId: string;
  role: Role;
  clubId: string | null;
  ownedClubId?: string | null;
  clubPending?: boolean;
  clubRejection?: ClubRejection | null;
  name: string;
  email: string;
};

export type ClubRejection = {
  kind: "REJECTED" | "WITHDRAWN";
  reason: string;
  rejectedAt: string | null;
  clubName: string;
};

export type ToolContext = Caller & {
  db: SupabaseClient;
  inboxAllowed?: boolean;
  selectedImage?: (ref: string) => import("./lib/hero.ts").DownloadedImage;
  siteUrl: string;
  now: () => Date;
  invoke: (name: string, body: unknown) => Promise<unknown>;
};

export type AuthFailure = { status: 401 | 403; error: string; description: string };

export const ROLE_REFUSED = "Asistenții AI se pot conecta doar la conturi de antrenor sau club.";
export const TOKEN_REFUSED = "Conectarea a expirat sau nu este validă. Conectează din nou asistentul la Motion.";

export function bearerToken(req: Request): string | null {
  const header = req.headers.get("Authorization") ?? "";
  const match = header.match(/^Bearer\s+(\S+)$/i);
  return match ? match[1] : null;
}

export function userClient(token: string): SupabaseClient {
  return createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_ANON_KEY")!, {
    global: { headers: { Authorization: `Bearer ${token}` } },
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
}

export type GrantRevoke = "revoked" | "failed";

const REVOKE_ATTEMPTS = 2;

function isTemporary(status: number): boolean {
  return status === 408 || status === 429 || status >= 500;
}

export type RevokeTarget = { baseUrl: string; anonKey: string; send: typeof fetch };

function envRevokeTarget(): RevokeTarget {
  return { baseUrl: Deno.env.get("SUPABASE_URL") ?? "", anonKey: Deno.env.get("SUPABASE_ANON_KEY") ?? "", send: fetch };
}

export async function revokeOwnGrant(
  token: string,
  clientId: string,
  target: RevokeTarget = envRevokeTarget(),
): Promise<GrantRevoke> {
  const url = `${target.baseUrl}/auth/v1/user/oauth/grants?client_id=${encodeURIComponent(clientId)}`;
  let last = "";
  for (let attempt = 1; attempt <= REVOKE_ATTEMPTS; attempt++) {
    try {
      const response = await target.send(url, {
        method: "DELETE",
        headers: { apikey: target.anonKey, Authorization: `Bearer ${token}` },
      });
      await response.body?.cancel();
      if (response.ok || response.status === 404) return "revoked";
      last = `http_${response.status}`;
      if (!isTemporary(response.status)) break;
    } catch (error) {
      last = error instanceof Error ? error.name : "network_error";
    }
  }
  console.error(JSON.stringify({ event: "mcp_grant_revoke_failed", clientId, reason: last }));
  return "failed";
}

type ClubRow = {
  id: string;
  name?: string | null;
  approved_at?: string | null;
  rejected_at?: string | null;
  rejection_kind?: string | null;
  rejection_reason?: string | null;
};

function rejectionOf(club: ClubRow | null): ClubRejection | null {
  if (!club || club.approved_at || !club.rejection_reason) return null;
  if (club.rejection_kind !== "REJECTED" && club.rejection_kind !== "WITHDRAWN") return null;
  return {
    kind: club.rejection_kind,
    reason: club.rejection_reason,
    rejectedAt: club.rejected_at ?? null,
    clubName: club.name ?? "",
  };
}

export async function resolveCaller(
  db: SupabaseClient,
  token: string,
  dropGrant: (token: string, clientId: string) => Promise<unknown> = revokeOwnGrant,
): Promise<Caller | AuthFailure> {
  const { data: claimsData, error: claimsError } = await db.auth.getClaims(token);
  const claims = claimsData?.claims as Record<string, unknown> | undefined;
  if (claimsError || !claims || typeof claims.sub !== "string") {
    return { status: 401, error: "invalid_token", description: TOKEN_REFUSED };
  }
  const clientId = typeof claims.client_id === "string" ? claims.client_id : "";
  if (!clientId) {
    return { status: 401, error: "invalid_token", description: TOKEN_REFUSED };
  }
  const [{ data: userData, error: userError }, { data: rows, error }] = await Promise.all([
    db.auth.getUser(token),
    db.rpc("my_profile"),
  ]);
  if (userError || userData?.user?.id !== claims.sub) {
    return { status: 401, error: "invalid_token", description: TOKEN_REFUSED };
  }
  const profile = (Array.isArray(rows) ? rows[0] : rows) as
    | { id: string; role: string; enabled: boolean; name: string; email: string }
    | undefined;
  if (error || !profile) {
    return { status: 401, error: "invalid_token", description: TOKEN_REFUSED };
  }
  if (profile.role !== "COACH" && profile.role !== "CLUB") {
    await dropGrant(token, clientId).catch(() => undefined);
    return { status: 403, error: "access_denied", description: ROLE_REFUSED };
  }
  if (profile.enabled !== true) {
    return { status: 403, error: "access_denied", description: ROLE_REFUSED };
  }
  const { data: clubs, error: clubError } = await db.rpc("my_club");
  if (clubError) return { status: 401, error: "invalid_token", description: TOKEN_REFUSED };
  const ownClub = ((clubs as ClubRow[] | null) ?? [])[0] ?? null;
  const ownClubId = ownClub?.id ?? null;
  return {
    userId: claims.sub,
    clientId,
    role: profile.role,
    clubId: profile.role === "CLUB" ? ownClubId : null,
    ownedClubId: profile.role === "COACH" ? ownClubId : null,
    clubPending: !!ownClub && !ownClub.approved_at,
    clubRejection: rejectionOf(ownClub),
    name: profile.name,
    email: profile.email,
  };
}

export function functionInvoker(db: SupabaseClient) {
  return async (name: string, body: unknown): Promise<unknown> => {
    const { data, error } = await db.functions.invoke(name, { body: body as Record<string, unknown> });
    if (!error) return data;
    const response = (error as { context?: Response }).context;
    let message = "Operația nu a reușit. Încearcă din nou.";
    let code = "FUNCTION_ERROR";
    if (response && typeof response.json === "function") {
      try {
        const payload = await response.json();
        if (typeof payload?.error === "string") message = payload.error;
        if (typeof payload?.code === "string") code = payload.code;
      } catch {
        code = "FUNCTION_ERROR";
      }
    }
    throw new ToolError(message, code);
  };
}

export function requireClub(ctx: ToolContext): string {
  if (ctx.role !== "CLUB" || !ctx.clubId) {
    throw new ToolError("Contul de club nu are încă un club asociat.", "NO_CLUB");
  }
  return ctx.clubId;
}

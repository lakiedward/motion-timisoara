import { createClient, type SupabaseClient } from "npm:@supabase/supabase-js@2.108.2";
import { ToolError } from "./lib/errors.ts";

export type Role = "COACH" | "CLUB";

export type Caller = {
  userId: string;
  clientId: string;
  role: Role;
  clubId: string | null;
  name: string;
  email: string;
};

export type ToolContext = Caller & {
  db: SupabaseClient;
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

// Revokes the caller's own grant for this assistant with the caller's token,
// the same call as "Deconectează" on the site. 2xx or 404 (already gone) count
// as revoked. A network error, 408, 429 or 5xx is retried once. Any failure is
// logged (client id and status only, never the token) and the 403 still stands;
// the grant is tried again on the assistant's next call, since every call is refused.
export async function revokeOwnGrant(
  token: string,
  clientId: string,
  send: typeof fetch = fetch,
): Promise<GrantRevoke> {
  const url = `${Deno.env.get("SUPABASE_URL")}/auth/v1/user/oauth/grants?client_id=${encodeURIComponent(clientId)}`;
  let last = "";
  for (let attempt = 1; attempt <= REVOKE_ATTEMPTS; attempt++) {
    try {
      const response = await send(url, {
        method: "DELETE",
        headers: { apikey: Deno.env.get("SUPABASE_ANON_KEY") ?? "", Authorization: `Bearer ${token}` },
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
  // getClaims only checks the signature. getUser asks Auth whether the session
  // still exists, so a revoked grant, a global sign-out, a password change or a
  // ban stops the assistant at once instead of when the access token expires.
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
    // The consent page never lets these roles approve, but Supabase's consent
    // endpoint can still be called directly. Drop the grant so it does not stay
    // on an account that has no "Asistenți conectați" screen to remove it.
    await dropGrant(token, clientId).catch(() => undefined);
    return { status: 403, error: "access_denied", description: ROLE_REFUSED };
  }
  if (profile.enabled !== true) {
    return { status: 403, error: "access_denied", description: ROLE_REFUSED };
  }
  let clubId: string | null = null;
  if (profile.role === "CLUB") {
    const { data: clubs, error: clubError } = await db.rpc("my_club");
    if (clubError) return { status: 401, error: "invalid_token", description: TOKEN_REFUSED };
    clubId = ((clubs as { id: string }[] | null) ?? [])[0]?.id ?? null;
  }
  return {
    userId: claims.sub,
    clientId,
    role: profile.role,
    clubId,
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

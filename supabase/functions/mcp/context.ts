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

// Revokes the caller's own grant for this assistant with the caller's token,
// the same call as "Deconectează" on the site. Best effort: the 403 stands either way.
export async function revokeOwnGrant(token: string, clientId: string): Promise<void> {
  try {
    const url = `${Deno.env.get("SUPABASE_URL")}/auth/v1/user/oauth/grants?client_id=${encodeURIComponent(clientId)}`;
    const response = await fetch(url, {
      method: "DELETE",
      headers: { apikey: Deno.env.get("SUPABASE_ANON_KEY")!, Authorization: `Bearer ${token}` },
    });
    await response.body?.cancel();
  } catch {
    // Ignored on purpose; the token is refused anyway.
  }
}

export async function resolveCaller(
  db: SupabaseClient,
  token: string,
  dropGrant: (token: string, clientId: string) => Promise<void> = revokeOwnGrant,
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
    await dropGrant(token, clientId);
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

import { createClient } from "npm:@supabase/supabase-js@2.108.2";
import type { Role, ToolContext } from "../../functions/mcp/context.ts";

export const BNR_RATE = 5_200_000;

const url = Deno.env.get("LOCAL_SUPABASE_URL") ?? "";
const key = Deno.env.get("LOCAL_ANON") ?? "";
const container = Deno.env.get("LOCAL_DB_CONTAINER") ?? "";
if (!/^http:\/\/(127\.0\.0\.1|localhost):\d+$/.test(url) || !key || !container) {
  throw new Error("Set LOCAL_SUPABASE_URL (local only), LOCAL_ANON and LOCAL_DB_CONTAINER.");
}

export async function sql(text: string): Promise<string> {
  const child = new Deno.Command("docker", {
    args: ["exec", "-i", container, "psql", "-XqAt", "-U", "postgres", "-d", "postgres", "-v", "ON_ERROR_STOP=1"],
    stdin: "piped",
    stdout: "piped",
  }).spawn();
  const writer = child.stdin.getWriter();
  await writer.write(new TextEncoder().encode(text));
  await writer.close();
  const result = await child.output();
  if (!result.success) throw new Error("Local SQL failed");
  return new TextDecoder().decode(result.stdout).trim();
}

export async function account(role: "COACH" | "CLUB" | "PARENT") {
  const db = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
  const { data, error } = await db.auth.signUp({
    email: `${crypto.randomUUID()}@local.test`,
    password: crypto.randomUUID(),
  });
  if (error || !data.user) throw new Error("Local sign-up failed");
  await sql(`begin; set local session_replication_role = replica;
    update public.profiles set role = '${role}', enabled = true where id = '${data.user.id}'; commit;`);
  return { db, id: data.user.id };
}

export type Account = Awaited<ReturnType<typeof account>>;

export function caller({ db, id }: Account, role: Role, clubId: string | null, ownedClubId: string | null): ToolContext {
  return {
    db, userId: id, role, clubId, ownedClubId, clientId: "local-test", name: "Test", email: "test@local.test",
    siteUrl: "http://localhost", now: () => new Date(), invoke: () => Promise.resolve({ eur_ron_millionths: BNR_RATE }),
  };
}

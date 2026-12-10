import type { ToolContext } from "../context.ts";
import { ToolError } from "./errors.ts";

export const WRITE_LIMIT = 60;
export const WRITE_WINDOW_MINUTES = 10;

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function assertWriteAllowed(ctx: ToolContext): Promise<void> {
  const since = new Date(ctx.now().getTime() - WRITE_WINDOW_MINUTES * 60_000).toISOString();
  const { count, error } = await ctx.db
    .from("mcp_action_log")
    .select("id", { count: "exact", head: true })
    .eq("user_id", ctx.userId)
    .gte("created_at", since);
  if (error) throw new ToolError("Nu am putut verifica limita de modificări. Încearcă din nou.", "RATE_CHECK");
  if ((count ?? 0) >= WRITE_LIMIT) {
    throw new ToolError(
      `Asistentul a făcut ${WRITE_LIMIT} modificări în ultimele ${WRITE_WINDOW_MINUTES} minute. Așteaptă câteva minute și reia.`,
      "RATE_LIMITED",
    );
  }
}

export function targetIdOf(args: Record<string, unknown>, result: unknown): string | null {
  const fromResult = (result as { id?: unknown } | null)?.id;
  for (const candidate of [fromResult, args.id, args.courseId, args.campId, args.occurrenceId]) {
    if (typeof candidate === "string" && UUID_RE.test(candidate)) return candidate;
  }
  return null;
}

export async function recordAction(
  ctx: ToolContext,
  tool: string,
  targetId: string | null,
  ok: boolean,
  errorCode: string | null,
): Promise<void> {
  const { error } = await ctx.db.from("mcp_action_log").insert({
    user_id: ctx.userId,
    client_id: ctx.clientId.slice(0, 200),
    tool,
    target_id: targetId,
    ok,
    error_code: errorCode ? errorCode.slice(0, 64) : null,
  });
  if (error) console.error("mcp_action_log insert failed", error.code);
}

import type { McpServer } from "npm:@modelcontextprotocol/server@2.4.0";
import { z } from "npm:zod@4.3.6";
import type { ClubRejection, Role, ToolContext } from "../context.ts";
import { GENERIC, ToolError } from "./errors.ts";
import { assertWriteAllowed, recordAction, targetIdOf } from "./journal.ts";

export type ToolKind = "read" | "write" | "destructive";

export type ToolDef<S extends z.ZodObject = z.ZodObject> = {
  name: string;
  title: string;
  description: string;
  input: S;
  kind: ToolKind;
  roles: Role[];
  openWorld?: boolean;
  /** The RPC binds to the signed-in profile, never a delegated club. */
  requiresInboxAccess?: boolean;
  run: (args: z.infer<S>, ctx: ToolContext) => Promise<unknown>;
};

export function defineTool<S extends z.ZodObject>(def: ToolDef<S>): ToolDef<S> {
  return def;
}

export type ToolResult = {
  content: { type: "text"; text: string }[];
  isError?: boolean;
};

export const AS_CLUB_ONLY = 'Unealta e pentru clubul tău: dă as: "club".';
export const AS_COACH_ONLY = 'Unealta e doar pentru contul tău de antrenor: folosește-o fără as: "club".';
export const AS_NOT_OWNER = 'as: "club" se folosește doar de un antrenor care deține un club.';
export const COACH_TOOL_FOR_CLUB = "Unealta e doar pentru contul de antrenor; un cont de club nu o poate folosi.";
export const CLUB_TOOL_FOR_COACH = "Unealta e doar pentru cluburi; contul tău de antrenor nu deține un club.";

/** True for a COACH account that owns a club: tools for clubs take an `as` argument. */
export function ownsClub(ctx: Pick<ToolContext, "role" | "ownedClubId">): boolean {
  return ctx.role === "COACH" && !!ctx.ownedClubId;
}

/**
 * Picks the subject a tool acts for. A COACH who owns a club acts as coach by default
 * and as his club with `as: "club"`: the tool then sees a CLUB context for that club,
 * so it calls the same ownership-checked tables and RPCs as the site's club pages.
 */
export function actingContext(
  def: Pick<ToolDef, "roles" | "requiresInboxAccess">,
  args: Record<string, unknown>,
  ctx: ToolContext,
): { args: Record<string, unknown>; ctx: ToolContext } {
  const { as, ...rest } = args;
  if (as !== undefined && as !== "coach" && as !== "club") {
    throw new ToolError('as poate fi doar "coach" sau "club".', "INVALID");
  }
  if (def.requiresInboxAccess && as !== undefined) {
    throw new ToolError("Notificările aparțin rolului activ al contului. Omite parametrul as.", "INVALID");
  }
  if (!ownsClub(ctx)) {
    if (as === "club" && ctx.role !== "CLUB") throw new ToolError(AS_NOT_OWNER, "INVALID");
    if (as === "coach" && ctx.role === "CLUB") {
      throw new ToolError("Un cont de club nu poate lucra ca antrenor.", "INVALID");
    }
    if (!def.roles.includes(ctx.role)) {
      throw new ToolError(ctx.role === "CLUB" ? COACH_TOOL_FOR_CLUB : CLUB_TOOL_FOR_COACH, "ROLE");
    }
    return { args: rest, ctx };
  }
  if (as === "club") {
    if (!def.roles.includes("CLUB")) throw new ToolError(AS_COACH_ONLY, "ROLE");
    return { args: rest, ctx: { ...ctx, role: "CLUB", clubId: ctx.ownedClubId! } };
  }
  if (!def.roles.includes("COACH")) throw new ToolError(AS_CLUB_ONLY, "ROLE");
  return { args: rest, ctx };
}

export const CLUB_PENDING =
  "Clubul așteaptă aprobarea unui administrator Motion. Până la aprobare poți schimba doar profilul clubului, logoul și coperta.";

const ONLY_PROFILE = "Până la aprobare poți schimba doar profilul clubului, logoul și coperta.";

const roDate = new Intl.DateTimeFormat("ro-RO", {
  timeZone: "Europe/Bucharest",
  day: "2-digit",
  month: "2-digit",
  year: "numeric",
});

function decisionDate(at: string | null): string | null {
  if (!at) return null;
  const date = new Date(at);
  return Number.isNaN(date.getTime()) ? null : roDate.format(date);
}

const CLUB_NEXT_STEP = "Corectează datele din profilul clubului, apoi retrimite clubul la verificare.";

export function clubRejectionMessage(rejection: ClubRejection): string {
  const date = decisionDate(rejection.rejectedAt);
  const on = date ? ` pe ${date}` : "";
  const name = rejection.clubName ? ` ${rejection.clubName}` : "";
  const lead = rejection.kind === "WITHDRAWN"
    ? `Un administrator Motion a retras aprobarea clubului${name}${on}. Clubul nu mai apare pe site și nu primește înscrieri noi; înscrierile existente rămân.`
    : `Un administrator Motion a respins clubul${name}${on}.`;
  return [lead, `Motiv: ${rejection.reason}`, CLUB_NEXT_STEP, ONLY_PROFILE].join("\n");
}
export function clubClosedMessage(ctx: Pick<ToolContext, "clubRejection">): string {
  return ctx.clubRejection ? clubRejectionMessage(ctx.clubRejection) : CLUB_PENDING;
}

const CLOSED_CODE = { REJECTED: "CLUB_REJECTED", WITHDRAWN: "CLUB_APPROVAL_WITHDRAWN" } as const;

const OPEN_WHILE_PENDING = new Set(["get_my_account", "update_club_profile", "set_club_image_from_url", "clear_club_image", "resubmit_club"]);

export function assertClubOpen(def: Pick<ToolDef, "name">, args: Record<string, unknown>, ctx: ToolContext): void {
  if (ctx.role !== "CLUB" || !ctx.clubPending) return;
  if (OPEN_WHILE_PENDING.has(def.name)) return;
  if (def.name === "create_photo_upload_link" && (args.place === "club_logo" || args.place === "club_hero")) return;
  throw new ToolError(clubClosedMessage(ctx), ctx.clubRejection ? CLOSED_CODE[ctx.clubRejection.kind] : "CLUB_PENDING_APPROVAL");
}

export async function runTool(def: ToolDef, rawArgs: unknown, caller: ToolContext): Promise<ToolResult> {
  let args = (rawArgs ?? {}) as Record<string, unknown>;
  let ctx = caller;
  const writes = def.kind !== "read";
  try {
    ({ args, ctx } = actingContext(def, args, caller));
    assertClubOpen(def, args, ctx);
    if (def.requiresInboxAccess && ctx.inboxAllowed !== true) {
      throw new ToolError("Accesul la notificări nu este autorizat.", "ROLE");
    }
    if (writes) await assertWriteAllowed(ctx);
    const result = await def.run(args as never, ctx);
    if (writes) await recordAction(ctx, def.name, targetIdOf(args, result), true, null);
    return { content: [{ type: "text", text: JSON.stringify(result ?? { ok: true }) }] };
  } catch (error) {
    const known = error instanceof ToolError;
    if (!known) console.error(`mcp tool ${def.name} failed`, error);
    const message = known ? error.message : GENERIC;
    const code = known ? error.code : "INTERNAL";
    if (writes && code !== "RATE_LIMITED" && code !== "RATE_CHECK") {
      await recordAction(ctx, def.name, targetIdOf(args, null), false, code);
    }
    return { content: [{ type: "text", text: JSON.stringify({ error: message, code, ...(known ? error.data : {}) }) }], isError: true };
  }
}

const AS_OPTIONAL = z.enum(["coach", "club"]).optional().describe(
  'Pentru cine lucrezi: "coach" (implicit, contul tău de antrenor) sau "club" (clubul pe care îl deții).',
);
const AS_REQUIRED = z.literal("club").describe('Unealta e pentru clubul pe care îl deții: dă "club".');

/** The tool as the caller sees it: a club owner's coach account gets `as` on the tools for clubs. */
export function toolFor(def: ToolDef, ctx: Pick<ToolContext, "role" | "ownedClubId">): ToolDef | null {
  const forOwn = def.roles.includes(ctx.role);
  const forClub = !def.requiresInboxAccess && ownsClub(ctx) && def.roles.includes("CLUB");
  if (!forClub) return forOwn ? def : null;
  return {
    ...def,
    input: def.input.extend({ as: forOwn ? AS_OPTIONAL : AS_REQUIRED }),
    description: forOwn
      ? `${def.description} Pentru clubul tău dă as: "club".`
      : `${def.description} Doar pentru clubul tău: dă as: "club".`,
  };
}

export function registerTools(server: McpServer, tools: ToolDef[], ctx: ToolContext): void {
  for (const tool of tools) {
    if (tool.requiresInboxAccess && ctx.inboxAllowed !== true) continue;
    const def = toolFor(tool, ctx);
    if (!def) continue;
    server.registerTool(
      def.name,
      {
        title: def.title,
        description: def.description,
        inputSchema: def.input,
        annotations: {
          title: def.title,
          readOnlyHint: def.kind === "read",
          destructiveHint: def.kind === "destructive",
          idempotentHint: def.kind === "read",
          openWorldHint: def.openWorld ?? false,
        },
      },
      (args: unknown) => runTool(def, args, ctx),
    );
  }
}

import type { McpServer } from "npm:@modelcontextprotocol/server@2.4.0";
import { z } from "npm:zod@4.3.6";
import type { Role, ToolContext } from "../context.ts";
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
  def: Pick<ToolDef, "roles">,
  args: Record<string, unknown>,
  ctx: ToolContext,
): { args: Record<string, unknown>; ctx: ToolContext } {
  const { as, ...rest } = args;
  if (as !== undefined && as !== "coach" && as !== "club") {
    throw new ToolError('as poate fi doar "coach" sau "club".', "INVALID");
  }
  if (!ownsClub(ctx)) {
    if (as === "club" && ctx.role !== "CLUB") throw new ToolError(AS_NOT_OWNER, "INVALID");
    if (as === "coach" && ctx.role === "CLUB") {
      throw new ToolError("Un cont de club nu poate lucra ca antrenor.", "INVALID");
    }
    if (!def.roles.includes(ctx.role)) {
      throw new ToolError("Unealta nu este disponibilă pentru tipul tău de cont.", "ROLE");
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

export async function runTool(def: ToolDef, rawArgs: unknown, caller: ToolContext): Promise<ToolResult> {
  let args = (rawArgs ?? {}) as Record<string, unknown>;
  let ctx = caller;
  const writes = def.kind !== "read";
  try {
    ({ args, ctx } = actingContext(def, args, caller));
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
    return { content: [{ type: "text", text: JSON.stringify({ error: message, code }) }], isError: true };
  }
}

const AS_OPTIONAL = z.enum(["coach", "club"]).optional().describe(
  'Pentru cine lucrezi: "coach" (implicit, contul tău de antrenor) sau "club" (clubul pe care îl deții).',
);
const AS_REQUIRED = z.literal("club").describe('Unealta e pentru clubul pe care îl deții: dă "club".');

/** The tool as the caller sees it: a club owner's coach account gets `as` on the tools for clubs. */
export function toolFor(def: ToolDef, ctx: Pick<ToolContext, "role" | "ownedClubId">): ToolDef | null {
  const forOwn = def.roles.includes(ctx.role);
  const forClub = ownsClub(ctx) && def.roles.includes("CLUB");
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

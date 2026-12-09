import type { McpServer } from "npm:@modelcontextprotocol/server@2.4.0";
import type { z } from "npm:zod@4.3.6";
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

export async function runTool(def: ToolDef, rawArgs: unknown, ctx: ToolContext): Promise<ToolResult> {
  const args = (rawArgs ?? {}) as Record<string, unknown>;
  const writes = def.kind !== "read";
  try {
    if (!def.roles.includes(ctx.role)) {
      throw new ToolError("Unealta nu este disponibilă pentru tipul tău de cont.", "ROLE");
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
    return { content: [{ type: "text", text: JSON.stringify({ error: message, code }) }], isError: true };
  }
}

export function registerTools(server: McpServer, tools: ToolDef[], ctx: ToolContext): void {
  for (const def of tools) {
    if (!def.roles.includes(ctx.role)) continue;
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

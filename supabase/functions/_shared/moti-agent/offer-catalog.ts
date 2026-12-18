import { z } from "npm:zod@4.3.6";
import type { Role } from "../../mcp/context.ts";
import { allTools } from "../../mcp/tools/index.ts";
import { ToolError } from "../../mcp/lib/errors.ts";
import { writeRulesFile, type attachment } from "./offer-files.ts";
import type { ToolDef } from "../../mcp/lib/define.ts";

const target = { kind: z.enum(["COURSE", "ACTIVITY", "CAMP"]), id: z.uuid() };
const file = { ...target, fileId: z.uuid() };
const media = {
  delete_gallery_photo: z.strictObject({ ...target, photoId: z.uuid() }),
  move_gallery_photo: z.strictObject({ ...target, photoId: z.uuid(), position: z.number().int().min(1).max(12) }),
  set_gallery_photo_caption: z.strictObject({ ...target, photoId: z.uuid(), caption: z.string().trim().max(60) }),
  set_rules_file: z.strictObject(file),
  remove_rules_file: z.strictObject(target),
  set_offer_hero_photo: z.strictObject(file),
  add_gallery_photo: z.strictObject({ ...file, consent: z.literal(true), caption: z.string().trim().max(60).optional() }),
};

export function definition(name: string) {
  const def = allTools.find((tool) => tool.name === name);
  if (!def) throw new ToolError("Operație necunoscută.", "INVALID");
  return def;
}

function form(name: string) {
  const { heroImageUrl: _url, ...shape } = definition(name).input.shape;
  return z.strictObject({
    ...shape, heroFileId: z.uuid(), intent: z.literal("create"),
    ...(name === "save_camp" ? { rules: z.string().trim().max(8000).nullish() } : {}),
  });
}

const edit = { id: z.uuid(), intent: z.literal("update") };
const camp = form("save_camp").extend({ id: z.uuid() });
const forms = new Map<string, z.ZodType>([
  ["save_camp", z.union([camp.omit({ id: true }), z.strictObject({ ...edit, title: z.string().trim().min(3).max(150) }), camp.omit({ heroFileId: true }).extend(edit)])],
  ...["course", "activity"].map((kind): [string, z.ZodType] => [
    "save_" + kind, z.union([form("create_" + kind), definition("update_" + kind).input.strict().extend(edit)]),
  ]),
  ...["delete_course", "delete_camp", "delete_activity", "set_course_active", "set_activity_active", "set_course_packages"]
    .map((name): [string, z.ZodType] => [name, definition(name).input.strict()]),
  ...Object.entries(media),
]);

export function operationCatalog(role: Role) {
  if (role !== "COACH" && role !== "CLUB") return [];
  return Array.from(forms, ([tool, schema]) => ({ tool, inputSchema: z.toJSONSchema(schema, { io: "input" }) }));
}

export type Draft = { tool: string; args: Record<string, unknown> };

export function parseDraft(input: Draft): Draft {
  const schema = forms.get(input.tool);
  const parsed = schema?.safeParse(input.args);
  if (!parsed?.success) throw new ToolError("Verifică operația și câmpurile propuse.", "INVALID");
  return { tool: input.tool, args: parsed.data as Record<string, unknown> };
}

export const tables = { course: "courses", activity: "activities", camp: "camps" } as const;

export function route({ tool, args }: Draft) {
  const kind = String(args.kind ?? tool.split("_")[1]).toLowerCase() as keyof typeof tables;
  const id = (args.id ?? args.courseId ?? null) as string | null;
  if (tool.startsWith("save_") && !(args.intent === "create" && !("id" in args) ||
    args.intent === "update" && z.uuid().safeParse(args.id).success)) {
    throw new ToolError("Alege crearea sau selectează oferta de modificat.", "INVALID");
  }
  const name = tool === "add_gallery_photo" ? "add_gallery_photo_from_url"
    : tool === "save_course" || tool === "save_activity" ? (args.intent === "update" ? "update_" : "create_") + kind : tool;
  return { kind, id, name, table: tables[kind] };
}

export function invocation(draft: Draft, previous: string | null, file?: Awaited<ReturnType<typeof attachment>>) {
  const { name, table, kind, id } = route(draft);
  if (name === "set_rules_file" || name === "remove_rules_file") {
    const def: ToolDef = {
      name, roles: ["COACH", "CLUB"], title: "Regulament PDF", description: "Fișier public",
      kind: name === "remove_rules_file" ? "destructive" : "write", input: media[name],
      run: (_, ctx) => writeRulesFile(ctx, table, id!, previous, file),
    };
    return { def, args: draft.args };
  }
  const def = definition(name);
  const { intent: _intent, heroFileId, fileId, consent, ...args } = draft.args;
  const ref = "motion:" + String(heroFileId ?? fileId);
  if (args.photoId) {
    args.kind = kind;
    delete args.id;
  }
  if (heroFileId) args.heroImageUrl = ref;
  if (fileId) Object.assign(args, { kind, imageUrl: ref, ...(consent ? { consentConfirmed: true } : {}) });
  return { def, args: def.input.strict().parse(args), ref };
}

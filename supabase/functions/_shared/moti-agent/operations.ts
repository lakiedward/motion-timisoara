import { z } from "npm:zod@4.3.6";
import { assertClubOpen, runTool } from "../../mcp/lib/define.ts";
import { fromDb, ToolError } from "../../mcp/lib/errors.ts";
import { GALLERY } from "../../mcp/tools/photos.ts";
import { campPaymentFields } from "../../mcp/tools/camps.ts";
import { attachment, digest, type OperationContext } from "./offer-files.ts";
import { invocation, parseDraft, route, type Draft } from "./offer-catalog.ts";

export { operationCatalog, type Draft } from "./offer-catalog.ts";
export type { OperationContext } from "./offer-files.ts";

export type Prepared = { draft: Draft; version: string; summary: string; effects: string[] };

const columns = {
  courses: "*,course_packages(*)",
  activities: "*",
  camps: "*,camp_age_prices(*),camp_adult_prices(*),camp_price_items(*)",
};

function forbidden(): never {
  throw new ToolError("Nu poți gestiona această ofertă din contul curent.", "ROLE");
}

function canonical(value: unknown): string {
  return JSON.stringify(value, (_, each) => each && typeof each === "object" && !Array.isArray(each)
    ? Object.fromEntries(Object.entries(each).sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0)) : each);
}

async function snapshot(ctx: OperationContext, draft: Draft) {
  const { table, id } = route(draft);
  if (!id) return null;
  const { data, error } = await ctx.db.from(table).select(columns[table]).eq("id", id).maybeSingle();
  if (error) throw fromDb(error);
  const row = data as unknown as Record<string, unknown> | null;
  if (!row || (ctx.role === "CLUB" ? row.club_id !== ctx.clubId :
    row.coach_id !== ctx.userId || row.club_id != null)) forbidden();
  if (draft.tool.includes("gallery")) {
    const gallery = GALLERY[route(draft).kind];
    const photos = await ctx.db.from(gallery.table).select("id,display_order,caption,storage_path")
      .eq(gallery.parent, id).order("display_order").order("id");
    if (photos.error) throw fromDb(photos.error);
    if (draft.args.photoId && !photos.data?.some((photo) => photo.id === draft.args.photoId)) forbidden();
    return { ...row, gallery: photos.data } as Record<string, unknown>;
  }
  return row;
}

function deposit(args: Record<string, unknown>, row: Record<string, unknown> | null) {
  const sum = (items: { amount: number }[]) => items.reduce((total, item) => total + item.amount, 0);
  const amounts = (args.agePrices as { components: { amount: number }[] }[]).map((age) => sum(age.components));
  amounts.push(sum(args.adultPrice as { amount: number }[]));
  const fields = campPaymentFields(args, amounts, row ?? undefined);
  const mode = fields.deposit_mode ?? row?.deposit_mode;
  const value = Number(fields.deposit_value ?? row?.deposit_value);
  if (mode === "OFF") return [];
  return amounts.map((price, i) => {
    const part = !price ? 0 : mode === "FIXED" ? value : Math.round(price * value / 100);
    return (i === amounts.length - 1 ? "Adult" : "Categoria " + (i + 1)) +
      ": avans " + part / 100 + " " + args.currency + ", rest " + (price - part) / 100 + " " + args.currency;
  });
}

export function checkActor(ctx: OperationContext) {
  if (!ctx.userId || (ctx.role !== "COACH" && ctx.role !== "CLUB") ||
    (ctx.role === "CLUB" ? !ctx.clubId || ctx.clubPending !== false : ctx.clubId != null)) forbidden();
}

export async function readOffers(ctx: OperationContext, kind: "course" | "camp" | "activity", id?: string) {
  checkActor(ctx);
  const target = z.enum(["course", "camp", "activity"]).parse(kind);
  if (id !== undefined) return snapshot(ctx, { tool: "list_gallery", args: { kind: target, id: z.uuid().parse(id) } });
  const query = ctx.db.from(({ course: "courses", camp: "camps", activity: "activities" })[target])
    .select(target === "camp" ? "id,title" : "id,name");
  const { data, error } = await (ctx.role === "CLUB" ? query.eq("club_id", ctx.clubId)
    : query.eq("coach_id", ctx.userId).is("club_id", null));
  if (error) throw fromDb(error);
  return data ?? [];
}

function completeCamp(input: Draft, row: Record<string, unknown> | null): Draft {
  if (!row || input.tool !== "save_camp" || input.args.agePrices) return input;
  const prices = row.camp_age_prices as Record<string, unknown>[];
  const adult = Array.isArray(row.camp_adult_prices) ? row.camp_adult_prices[0] : row.camp_adult_prices;
  if (row.pricing_mode !== "by_age" || !prices?.length || !adult) {
    throw new ToolError("Verifică tarifele înainte de a edita tabăra.", "INVALID");
  }
  const components = (price: Record<string, unknown>) => {
    const items = price.components as { amount: number }[];
    if (!Array.isArray(items) || items.reduce((total, item) => total + item.amount, 0) !== price.amount) {
      throw new ToolError("Verifică structura tarifelor.", "INVALID");
    }
    return items;
  };
  return parseDraft({ tool: input.tool, args: {
    ...input.args, description: row.description, locationId: row.location_id, locationText: row.location_text,
    capacity: row.capacity, periodStart: row.period_start, periodEnd: row.period_end,
    currency: row.currency, eurRonRateMicros: row.eur_ron_rate_micros,
    agePrices: [...prices].sort((a, b) => Number(a.display_order) - Number(b.display_order))
      .map((age) => ({ ageFrom: age.age_from, ageTo: age.age_to, components: components(age) })),
    adultPrice: components(adult),
  } });
}

async function inspect(ctx: OperationContext, input: Draft) {
  checkActor(ctx);
  const initial = parseDraft(input);
  const row = await snapshot(ctx, initial);
  const draft = completeCamp(initial, row);
  const { args, tool } = draft;
  const { id, name, table, kind } = route(draft);
  assertClubOpen({ name }, args, ctx);
  if (args.coachId && ctx.role !== "CLUB") forbidden();
  if (ctx.role === "CLUB" && !id && kind !== "camp" && !args.coachId) forbidden();
  if (name.startsWith("update_") && !Object.keys(args).some((key) =>
    key !== "id" && key !== "intent" && args[key] !== undefined)) {
    throw new ToolError("Nu ai ales modificări.", "INVALID");
  }
  const fileId = args.heroFileId ?? args.fileId;
  const purpose = tool === "set_rules_file" ? "rules" : tool === "add_gallery_photo" ? "gallery" : "hero";
  const file = fileId ? await attachment(ctx, String(fileId), table, id, purpose) : undefined;
  const { def, args: payload, ref } = invocation(draft, row?.rules_file_storage_path as string ?? null, file);
  const label = row?.title ?? row?.name ?? args.title ?? args.name;
  const summary = def.title + " · " + label + (id ? " (" + id + ")" : "");
  const effects = [name.startsWith("delete_") || name === "remove_rules_file" ? "Ștergere definitivă" : "Salvare în Motion"];
  if (!id) effects.push(args.active === false ? "Oferta rămâne ascunsă" : "Oferta devine publică");
  if (tool === "save_camp") {
    if (id) effects.push("Înlocuiește detaliile și tarifele. Câmpurile opționale de descriere, locație și capacitate lipsă se golesc.");
    effects.push(...deposit(args, row));
  }
  if (id && args.active !== undefined) effects.push(args.active ? "Publică oferta" : "Ascunde oferta");
  if (args.schedule) effects.push("Generează ședințele conform programului.");
  if (args.packages) effects.push("Înlocuiește pachetele.");
  if (file) effects.push("Fișier public: " + file.name + " (" + file.bytes.length + " octeți)");
  if (tool === "set_rules_file") effects.push("Adaugă sau înlocuiește PDF-ul, păstrează textul.");
  if (tool === "remove_rules_file") effects.push("Elimină fișierul regulamentului, păstrează textul.");
  const version = await digest(new TextEncoder().encode(canonical([
    ctx.userId, ctx.role, ctx.clubId, draft, row, file?.hash, summary, effects,
  ])));
  return { prepared: { draft, version, summary, effects }, def, payload, file, ref };
}

export async function prepareOperation<T extends string>(ctx: OperationContext, draft: Draft & { tool: T }):
  Promise<Prepared & { draft: Draft & { tool: T } }> {
  const { prepared } = await inspect(ctx, draft);
  return { ...prepared, draft: { ...prepared.draft, tool: draft.tool } };
}

export async function executeOperation(ctx: OperationContext, prepared: Prepared, confirmationId: string):
  Promise<{ status: "succeeded" | "partial"; result: unknown }> {
  if (!z.uuid().safeParse(confirmationId).success) forbidden();
  const current = await inspect(ctx, prepared.draft);
  if (current.prepared.version !== prepared.version || current.prepared.summary !== prepared.summary ||
    canonical(current.prepared.effects) !== canonical(prepared.effects)) {
    throw new ToolError("Oferta sau propunerea s-a schimbat. Verifică și confirmă din nou.", "CONFLICT");
  }
  if (await ctx.verifyClaim?.({
    confirmationId, userId: ctx.userId, clubId: ctx.clubId,
    version: current.prepared.version, tool: current.prepared.draft.tool,
  }) !== true) forbidden();
  const response = await runTool(current.def, current.payload, {
    ...ctx,
    selectedImage: (ref) => {
      if (ref !== current.ref || !current.file?.image) forbidden();
      return current.file.image;
    },
  });
  const result = JSON.parse(response.content[0].text);
  if (response.isError) throw new ToolError(result.error, result.code);
  const { table, name } = route(current.prepared.draft);
  if (name.startsWith("create_") || name.startsWith("update_") || name === "save_camp") {
    const field = table === "camps" ? "title" : "name";
    const expected = current.payload[field];
    try {
      const { data, error } = await ctx.db.from(table).select(field + ",hero_photo_storage_path")
        .eq("id", result.id).maybeSingle();
      const saved = data as unknown as Record<string, unknown> | null;
      if (error || !saved || (expected !== undefined && saved[field] !== expected) ||
        (current.file && !saved.hero_photo_storage_path)) throw new Error();
    } catch {
      return { status: "partial", result: { id: result.id, warning: "Verifică oferta salvată înainte de orice reluare." } };
    }
  }
  return { status: result.warning ? "partial" : "succeeded", result };
}

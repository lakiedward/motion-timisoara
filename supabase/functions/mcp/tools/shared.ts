import { z } from "npm:zod@4.3.6";
import type { ToolContext } from "../context.ts";
import { fromDb, ToolError } from "../lib/errors.ts";

export const id = (what: string) => z.string().uuid().describe(`Id-ul (UUID) ${what}.`);

export const minorUnits = (what: string) =>
  z.number().int().min(0).max(99_999_999).describe(
    `${what}, în subunități ale monedei: bani pentru RON (50 lei = 5000), cenți pentru EUR.`,
  );

export const currency = z.enum(["RON", "EUR"]).describe(
  "Moneda. Pentru EUR, cursul BNR al zilei se ia automat dacă nu dai eurRonRateMicros.",
);

export const eurRate = z.number().int().positive().max(100_000_000).describe(
  "Curs EUR/RON în milionimi (5,0731 lei = 5073100). Implicit cursul BNR al zilei.",
);

export { LEVELS, LOCATION_TYPES } from "../lib/constants.ts";

export const heroUrl = z.string().url().max(2000).describe(
  "Adresa https a pozei principale (JPEG, PNG sau WebP, maxim 8 MB). Site-ul o cere la creare.",
);

export function ageOn(birthDate: string | null, on: Date): number | null {
  if (!birthDate) return null;
  const [y, m, d] = birthDate.split("-").map(Number);
  let age = on.getUTCFullYear() - y;
  if (on.getUTCMonth() + 1 < m || (on.getUTCMonth() + 1 === m && on.getUTCDate() < d)) age--;
  return age;
}

export const TOTAL_SPOTS =
  "Numărul total de locuri, cel puțin cât numărul de înscriși. null = nelimitat. Pentru „X locuri libere” folosește set_offer_free_spots.";

export function link(ctx: ToolContext, path: string): string {
  return `${ctx.siteUrl.replace(/\/$/, "")}${path}`;
}

export function panel(ctx: ToolContext): "/coach" | "/club" {
  return ctx.role === "CLUB" ? "/club" : "/coach";
}

export async function resolveRate(
  ctx: ToolContext,
  cur: "RON" | "EUR",
  given: number | null | undefined,
): Promise<number | null> {
  if (cur === "RON") return null;
  if (given) return given;
  const data = await ctx.invoke("bnr-rate", {}) as { eur_ron_millionths?: unknown } | null;
  const rate = Number(data?.eur_ron_millionths);
  if (!Number.isInteger(rate) || rate <= 0) {
    throw new ToolError("Cursul BNR nu este disponibil acum, deci oferta în EUR nu se poate salva.", "BNR");
  }
  return rate;
}

export function checkAges(from: number | null | undefined, to: number | null | undefined) {
  if (from != null && to != null && from > to) {
    throw new ToolError("Vârsta minimă nu poate fi mai mare decât vârsta maximă.", "INVALID");
  }
}

export function checkUpdatedAges(next: Record<string, unknown>, current: Record<string, unknown>) {
  const value = (column: string) => (column in next ? next[column] : current[column]) as number | null;
  checkAges(value("age_from"), value("age_to"));
}

export async function hasOpenEnrollments(
  ctx: ToolContext,
  kind: "COURSE" | "ACTIVITY",
  entityId: string,
): Promise<boolean> {
  const { count, error } = await ctx.db
    .from("enrollments")
    .select("id", { count: "exact", head: true })
    .eq("kind", kind)
    .eq("entity_id", entityId)
    .in("status", ["ACTIVE", "PENDING"]);
  if (error) throw fromDb(error);
  return (count ?? 0) > 0;
}

export function lockedChanges(
  current: Record<string, unknown>,
  next: Record<string, unknown>,
  fields: string[],
): string[] {
  return fields.filter((field) => field in next && next[field] !== current[field]);
}

const OFFER_LABEL ={ courses: "Cursul", activities: "Activitatea", camps: "Tabăra" } as const;

export async function deleteOffer(
  ctx: ToolContext,
  table: "courses" | "activities" | "camps",
  offerId: string,
): Promise<{ id: string; deleted: true }> {
  const { data, error } = await ctx.db.from(table).delete().eq("id", offerId)
    .select("id").maybeSingle();
  if (error?.code === "23503") {
    if (table === "courses") throw new ToolError("Cursul are istoric salvat. Îl poți dezactiva.", "HAS_HISTORY");
    const advice = table === "activities" ? " O poți dezactiva." : "";
    throw new ToolError(`Oferta are înscrieri, prezențe sau rezultate salvate.${advice}`, "HAS_HISTORY");
  }
  if (error?.code === "42501" || (!error && !data)) {
    throw new ToolError(`${OFFER_LABEL[table]} nu mai este disponibil(ă) sau nu ai permisiunea să o ștergi.`, "NOT_FOUND");
  }
  if (error) throw fromDb(error, "Ștergerea a eșuat. Încearcă din nou.");
  return { id: offerId, deleted: true };
}

export function requireClubIfClub(ctx: ToolContext): string | null {
  if (ctx.role !== "CLUB") return null;
  if (!ctx.clubId) throw new ToolError("Contul de club nu are încă un club asociat.", "NO_CLUB");
  return ctx.clubId;
}

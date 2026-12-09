import { z } from "npm:zod@4.3.6";
import type { ToolContext } from "../context.ts";
import { defineTool } from "../lib/define.ts";
import { fromDb, ToolError } from "../lib/errors.ts";
import { setHeroFromUrl } from "../lib/hero.ts";
import { isEndAfterStart, normalizeTime } from "../lib/occurrences.ts";
import {
  checkAges,
  currency,
  deleteOffer,
  eurRate,
  hasOpenEnrollments,
  heroUrl,
  id,
  link,
  lockedChanges,
  minorUnits,
  panel,
  requireClubIfClub,
  resolveRate,
} from "./shared.ts";

const fields = {
  name: z.string().trim().min(2).max(120),
  description: z.string().trim().max(5000).nullable().optional(),
  sportId: id("sportului (vezi list_sports)"),
  locationId: id("locației (vezi list_locations cu scope=selectable)"),
  coachId: id("antrenorului din club (vezi list_club_coaches, câmpul userId)").optional(),
  activityDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).describe("Data, AAAA-LL-ZZ."),
  startTime: z.string().regex(/^\d{2}:\d{2}$/).describe("Ora de început, HH:MM."),
  endTime: z.string().regex(/^\d{2}:\d{2}$/).describe("Ora de sfârșit, HH:MM."),
  price: minorUnits("Prețul"),
  capacity: z.number().int().min(1).max(10_000).nullable().optional(),
  ageFrom: z.number().int().min(0).max(120).nullable().optional(),
  ageTo: z.number().int().min(0).max(120).nullable().optional(),
  currency,
  eurRonRateMicros: eurRate.nullable().optional(),
};

const COLUMN: Record<string, string> = {
  name: "name", description: "description", sportId: "sport_id", locationId: "location_id",
  activityDate: "activity_date", startTime: "start_time", endTime: "end_time", price: "price",
  capacity: "capacity", ageFrom: "age_from", ageTo: "age_to", currency: "currency",
};

const LOCKED = ["sport_id", "location_id", "currency", "price"];

function toRow(args: Record<string, unknown>) {
  const row: Record<string, unknown> = {};
  for (const [key, column] of Object.entries(COLUMN)) if (args[key] !== undefined) row[column] = args[key];
  for (const key of ["start_time", "end_time"]) if (typeof row[key] === "string") row[key] = normalizeTime(row[key] as string);
  return row;
}

function checkTimes(start: unknown, end: unknown) {
  if (typeof start === "string" && typeof end === "string" && !isEndAfterStart(start, end)) {
    throw new ToolError("Ora de sfârșit trebuie să fie după ora de început.", "INVALID");
  }
}

async function readActivity(ctx: ToolContext, activityId: string) {
  const { data, error } = await ctx.db.from("activities").select("*").eq("id", activityId).maybeSingle();
  if (error) throw fromDb(error);
  if (!data) throw new ToolError("Activitatea nu există sau nu ai acces la ea.", "NOT_FOUND");
  return data as Record<string, unknown>;
}

export const activityTools = [
  defineTool({
    name: "list_activities",
    title: "Activitățile mele",
    description: "Activitățile tale (evenimente de o zi), cele mai noi primele; la club, toate activitățile clubului.",
    input: z.object({}),
    kind: "read",
    roles: ["COACH", "CLUB"],
    run: async (_args, ctx) => {
      const clubId = requireClubIfClub(ctx);
      const select =
        "id, name, active, activity_date, start_time, end_time, price, currency, capacity, sport:sports(id,name), location:locations(id,name)" +
        (clubId ? ", coach:profiles!activities_coach_id_fkey(id,name)" : "");
      const query = ctx.db.from("activities").select(select);
      const { data, error } = await (clubId ? query.eq("club_id", clubId) : query.eq("coach_id", ctx.userId))
        .order("activity_date", { ascending: false });
      if (error) throw fromDb(error);
      return { activities: data ?? [] };
    },
  }),
  defineTool({
    name: "get_activity",
    title: "Detaliile unei activități",
    description: "O activitate, cu precizarea dacă are înscrieri active.",
    input: z.object({ id: id("activității") }),
    kind: "read",
    roles: ["COACH", "CLUB"],
    run: async ({ id: activityId }, ctx) => ({
      ...(await readActivity(ctx, activityId)),
      hasActiveEnrollments: await hasOpenEnrollments(ctx, "ACTIVITY", activityId),
      editLink: link(ctx, `${panel(ctx)}/activities/${activityId}/edit`),
    }),
  }),
  defineTool({
    name: "create_activity",
    title: "Creează o activitate",
    description: "Creează o activitate de o zi, cu poza principală (obligatorie). La club, coachId este obligatoriu.",
    input: z.object({
      ...fields,
      currency: currency.default("RON"),
      heroImageUrl: heroUrl,
      active: z.boolean().default(true).describe("false = salvată dar ascunsă de părinți."),
    }),
    kind: "write",
    roles: ["COACH", "CLUB"],
    run: async (args, ctx) => {
      const clubId = requireClubIfClub(ctx);
      if (clubId && !args.coachId) throw new ToolError("Alege antrenorul clubului (coachId).", "INVALID");
      checkAges(args.ageFrom, args.ageTo);
      checkTimes(args.startTime, args.endTime);
      const row: Record<string, unknown> = {
        ...toRow(args),
        eur_ron_rate_micros: await resolveRate(ctx, args.currency, args.eurRonRateMicros),
        active: false,
        ...(clubId ? { club_id: clubId, coach_id: args.coachId, payment_recipient: "CLUB" } : { coach_id: ctx.userId }),
      };
      const { data, error } = await ctx.db.from("activities").insert(row).select("id").single();
      if (error) throw fromDb(error, "Nu am putut crea activitatea.");
      const activityId = (data as { id: string }).id;
      try {
        await setHeroFromUrl(ctx, "activities", activityId, args.heroImageUrl);
      } catch (cause) {
        await ctx.db.from("activities").delete().eq("id", activityId);
        throw cause;
      }
      if (args.active) {
        const { error: activateError } = await ctx.db.from("activities").update({ active: true }).eq("id", activityId)
          .select("id").single();
        if (activateError) throw fromDb(activateError);
      }
      return { id: activityId, active: args.active, editLink: link(ctx, `${panel(ctx)}/activities/${activityId}/edit`) };
    },
  }),
  defineTool({
    name: "update_activity",
    title: "Modifică o activitate",
    description:
      "Schimbă doar câmpurile date. Sportul, locația, moneda și prețul nu se pot schimba cât activitatea are înscrieri active.",
    input: z.object(fields).partial().extend({ id: id("activității") }),
    kind: "write",
    roles: ["COACH", "CLUB"],
    run: async (args, ctx) => {
      const current = await readActivity(ctx, args.id);
      const next = toRow(args);
      if (args.coachId !== undefined) {
        if (ctx.role !== "CLUB") throw new ToolError("Doar clubul schimbă antrenorul unei activități.", "INVALID");
        next.coach_id = args.coachId;
      }
      checkAges((next.age_from ?? current.age_from) as number | null, (next.age_to ?? current.age_to) as number | null);
      checkTimes(next.start_time ?? current.start_time, next.end_time ?? current.end_time);
      if (next.currency !== undefined || args.eurRonRateMicros !== undefined) {
        next.eur_ron_rate_micros = await resolveRate(
          ctx,
          (next.currency ?? current.currency) as "RON" | "EUR",
          args.eurRonRateMicros ?? null,
        );
      }
      if (!Object.keys(next).length) throw new ToolError("Nu ai dat niciun câmp de schimbat.", "INVALID");
      if (lockedChanges(current, next, LOCKED).length && await hasOpenEnrollments(ctx, "ACTIVITY", args.id)) {
        throw new ToolError(
          "Activitatea are înscrieri active: sportul, locația, moneda și prețul nu se mai pot schimba.",
          "LOCKED",
        );
      }
      const { error } = await ctx.db.from("activities").update(next).eq("id", args.id).select("id").single();
      if (error) throw fromDb(error);
      return { id: args.id, updated: Object.keys(next) };
    },
  }),
  defineTool({
    name: "set_activity_active",
    title: "Publică sau ascunde o activitate",
    description: "active=false ascunde activitatea de părinți fără să o șteargă.",
    input: z.object({ id: id("activității"), active: z.boolean() }),
    kind: "destructive",
    roles: ["COACH", "CLUB"],
    run: async ({ id: activityId, active }, ctx) => {
      if (active && !(await readActivity(ctx, activityId)).hero_photo_storage_path) {
        throw new ToolError("Activitatea nu are poză principală. Adaug-o cu set_offer_hero_photo.", "NO_HERO");
      }
      const { data, error } = await ctx.db.from("activities").update({ active }).eq("id", activityId)
        .select("id, name, active").single();
      if (error) throw fromDb(error);
      return data;
    },
  }),
  defineTool({
    name: "delete_activity",
    title: "Șterge o activitate",
    description: "Șterge definitiv o activitate fără istoric. Una cu înscrieri sau prezențe nu se șterge; dezactiveaz-o.",
    input: z.object({ id: id("activității") }),
    kind: "destructive",
    roles: ["COACH", "CLUB"],
    run: ({ id: activityId }, ctx) => deleteOffer(ctx, "activities", activityId),
  }),
];

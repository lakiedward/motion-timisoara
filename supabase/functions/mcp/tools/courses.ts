import { z } from "npm:zod@4.3.6";
import type { ToolContext } from "../context.ts";
import { defineTool } from "../lib/define.ts";
import { fromDb, ToolError } from "../lib/errors.ts";
import { setHeroFromUrl } from "../lib/hero.ts";
import { programToRule, ruleToProgram } from "../lib/occurrences.ts";
import { regenerateCourseOccurrences } from "../lib/regenerate.ts";
import {
  checkAges,
  currency,
  deleteOffer,
  eurRate,
  hasOpenEnrollments,
  heroUrl,
  id,
  LEVELS,
  link,
  lockedChanges,
  minorUnits,
  panel,
  requireClubIfClub,
  resolveRate,
} from "./shared.ts";

const programDay = z.object({
  weekday: z.number().int().min(1).max(7).describe("1 = luni … 7 = duminică."),
  start: z.string().regex(/^\d{2}:\d{2}$/).describe("Ora de început, HH:MM."),
  end: z.string().regex(/^\d{2}:\d{2}$/).describe("Ora de sfârșit, HH:MM."),
});

export const packageInput = z.object({
  id: z.string().uuid().optional().describe("Id-ul pachetului existent, ca să-l păstrezi."),
  sessions: z.number().int().min(1).max(100).describe("Numărul de ședințe din pachet."),
  price: z.number().int().min(1).max(10_000_000).describe("Prețul pachetului în subunități (bani/cenți)."),
  validity: z.enum(["NONE", "CALENDAR_MONTH", "DAYS"]).describe(
    "NONE = fără expirare; CALENDAR_MONTH = expiră la sfârșitul lunii; DAYS = valabil un număr de zile.",
  ),
  validityDays: z.number().int().min(7).max(365).nullable().optional().describe("Zile de valabilitate, doar pentru DAYS."),
});

const packagesInput = z.array(packageInput).max(4).describe(
  "Pachetele de ședințe (maxim 4, toate cu aceeași valabilitate). Lista dată înlocuiește pachetele existente.",
);

const courseFields = {
  name: z.string().trim().min(2).max(120),
  sportId: id("sportului (vezi list_sports)"),
  locationId: id("locației (vezi list_locations cu scope=selectable)"),
  coachId: id("antrenorului din club care ține cursul (vezi list_club_coaches, câmpul userId)").optional(),
  level: z.enum(LEVELS).nullable().optional(),
  ageFrom: z.number().int().min(0).max(120).nullable().optional(),
  ageTo: z.number().int().min(0).max(120).nullable().optional(),
  capacity: z.number().int().min(1).max(10_000).nullable().optional().describe("Locuri; gol = nelimitat."),
  pricePerSession: minorUnits("Prețul pe ședință"),
  currency,
  eurRonRateMicros: eurRate.nullable().optional(),
  description: z.string().trim().max(5000).nullable().optional(),
  schedule: z.array(programDay).min(1).max(7).describe("Programul săptămânal; o intrare pe zi."),
};

const LOCKED = ["sport_id", "location_id", "currency", "price_per_session"];

function validatePackages(packages: z.infer<typeof packagesInput>) {
  if (new Set(packages.map((p) => p.validity)).size > 1) {
    throw new ToolError("Pachetele unui curs au toate aceeași valabilitate.", "INVALID");
  }
  for (const p of packages) {
    if (p.validity === "DAYS" && !p.validityDays) {
      throw new ToolError("Pentru valabilitatea DAYS completează validityDays (7–365).", "INVALID");
    }
  }
  return packages.map((p) => ({
    ...(p.id ? { id: p.id } : {}),
    sessions: p.sessions,
    price: p.price,
    validity: p.validity,
    validityDays: p.validity === "DAYS" ? p.validityDays : null,
  }));
}

async function savePackages(ctx: ToolContext, courseId: string, packages: z.infer<typeof packagesInput>) {
  const { data, error } = await ctx.db.rpc("save_course_packages", {
    p_course_id: courseId,
    p_packages: validatePackages(packages),
  });
  if (error) throw fromDb(error, "Nu am putut salva pachetele.");
  return data ?? [];
}

function courseView(row: Record<string, unknown>) {
  const { recurrence_rule, price: _legacy, ...rest } = row;
  return { ...rest, schedule: ruleToProgram(recurrence_rule as string | null) };
}

async function readCourse(ctx: ToolContext, courseId: string) {
  const { data, error } = await ctx.db.from("courses").select("*").eq("id", courseId).maybeSingle();
  if (error) throw fromDb(error);
  if (!data) throw new ToolError("Cursul nu există sau nu ai acces la el.", "NOT_FOUND");
  return data as Record<string, unknown>;
}

export const courseTools = [
  defineTool({
    name: "list_courses",
    title: "Cursurile mele",
    description: "Cursurile tale (la club: toate cursurile clubului), cu sport, locație și stare.",
    input: z.object({}),
    kind: "read",
    roles: ["COACH", "CLUB"],
    run: async (_args, ctx) => {
      const clubId = requireClubIfClub(ctx);
      const select = clubId
        ? "id, name, active, level, price_per_session, currency, capacity, hero_photo_storage_path, sport:sports(id,name), location:locations(id,name), coach:profiles!courses_coach_id_fkey(id,name)"
        : "id, name, active, level, price_per_session, currency, capacity, hero_photo_storage_path, sport:sports(id,name), location:locations(id,name,city)";
      const query = ctx.db.from("courses").select(select);
      const { data, error } = await (clubId ? query.eq("club_id", clubId) : query.eq("coach_id", ctx.userId))
        .order("name");
      if (error) throw fromDb(error);
      return { courses: data ?? [] };
    },
  }),
  defineTool({
    name: "get_course",
    title: "Detaliile unui curs",
    description: "Un curs cu programul săptămânal, pachetele și dacă are înscrieri active.",
    input: z.object({ id: id("cursului") }),
    kind: "read",
    roles: ["COACH", "CLUB"],
    run: async ({ id: courseId }, ctx) => {
      const course = await readCourse(ctx, courseId);
      const [packages, enrolled] = await Promise.all([
        ctx.db.from("course_packages").select("id, position, sessions, price, validity, validity_days")
          .eq("course_id", courseId).order("position"),
        hasOpenEnrollments(ctx, "COURSE", courseId),
      ]);
      if (packages.error) throw fromDb(packages.error);
      return {
        ...courseView(course),
        packages: packages.data ?? [],
        hasActiveEnrollments: enrolled,
        editLink: link(ctx, `${panel(ctx)}/courses/${courseId}/edit`),
      };
    },
  }),
  defineTool({
    name: "create_course",
    title: "Creează un curs",
    description:
      "Creează un curs cu program săptămânal și poza principală (obligatorie), generează ședințele pe 8 săptămâni și, opțional, pachetele. La club, coachId este obligatoriu.",
    input: z.object({
      ...courseFields,
      currency: currency.default("RON"),
      heroImageUrl: heroUrl,
      packages: packagesInput.optional(),
      active: z.boolean().default(true).describe("false = salvat dar ascuns de părinți."),
    }),
    kind: "write",
    roles: ["COACH", "CLUB"],
    run: async (args, ctx) => {
      const clubId = requireClubIfClub(ctx);
      if (clubId && !args.coachId) throw new ToolError("Alege antrenorul clubului care ține cursul (coachId).", "INVALID");
      checkAges(args.ageFrom, args.ageTo);
      const recurrence = programToRule(args.schedule);
      if (args.packages?.length) validatePackages(args.packages);
      const rate = await resolveRate(ctx, args.currency, args.eurRonRateMicros);
      const row: Record<string, unknown> = {
        name: args.name,
        sport_id: args.sportId,
        location_id: args.locationId,
        level: args.level ?? null,
        age_from: args.ageFrom ?? null,
        age_to: args.ageTo ?? null,
        capacity: args.capacity ?? null,
        price_per_session: args.pricePerSession,
        price: args.pricePerSession,
        currency: args.currency,
        eur_ron_rate_micros: rate,
        description: args.description ?? null,
        recurrence_rule: recurrence,
        active: false,
        ...(clubId
          ? { club_id: clubId, coach_id: args.coachId, payment_recipient: "CLUB" }
          : { coach_id: ctx.userId }),
      };
      const { data, error } = await ctx.db.from("courses").insert(row).select("id").single();
      if (error) throw fromDb(error, "Nu am putut crea cursul.");
      const courseId = (data as { id: string }).id;
      let sessions = 0;
      try {
        sessions = await regenerateCourseOccurrences(ctx, courseId, recurrence);
        await setHeroFromUrl(ctx, "courses", courseId, args.heroImageUrl);
        if (args.packages?.length) await savePackages(ctx, courseId, args.packages);
      } catch (cause) {
        await ctx.db.from("courses").delete().eq("id", courseId);
        throw cause;
      }
      if (args.active) {
        const { error: activateError } = await ctx.db.from("courses").update({ active: true }).eq("id", courseId)
          .select("id").single();
        if (activateError) throw fromDb(activateError, "Cursul s-a salvat, dar nu l-am putut activa. Folosește set_course_active.");
      }
      return { id: courseId, active: args.active, sessionsGenerated: sessions, editLink: link(ctx, `${panel(ctx)}/courses/${courseId}/edit`) };
    },
  }),
  defineTool({
    name: "update_course",
    title: "Modifică un curs",
    description:
      "Schimbă doar câmpurile date. Dacă schimbi programul, ședințele viitoare fără prezență se refac. Sportul, locația, moneda și prețul nu se pot schimba cât cursul are înscrieri active.",
    input: z.object(courseFields).partial().extend({ id: id("cursului") }),
    kind: "write",
    roles: ["COACH", "CLUB"],
    run: async (args, ctx) => {
      const current = await readCourse(ctx, args.id);
      const next: Record<string, unknown> = {};
      const map: [keyof typeof courseFields, string][] = [
        ["name", "name"], ["sportId", "sport_id"], ["locationId", "location_id"], ["level", "level"],
        ["ageFrom", "age_from"], ["ageTo", "age_to"], ["capacity", "capacity"],
        ["pricePerSession", "price_per_session"], ["currency", "currency"], ["description", "description"],
      ];
      for (const [from, to] of map) if (args[from] !== undefined) next[to] = args[from];
      if (args.coachId !== undefined) {
        if (ctx.role !== "CLUB") throw new ToolError("Doar clubul schimbă antrenorul unui curs.", "INVALID");
        next.coach_id = args.coachId;
      }
      if (args.schedule) next.recurrence_rule = programToRule(args.schedule);
      checkAges(
        (next.age_from ?? current.age_from) as number | null,
        (next.age_to ?? current.age_to) as number | null,
      );
      if (next.price_per_session !== undefined) next.price = next.price_per_session;
      const cur = (next.currency ?? current.currency) as "RON" | "EUR";
      if (next.currency !== undefined || args.eurRonRateMicros !== undefined) {
        next.eur_ron_rate_micros = await resolveRate(ctx, cur, args.eurRonRateMicros ?? null);
      }
      const locked = lockedChanges(current, next, LOCKED);
      if (locked.length && await hasOpenEnrollments(ctx, "COURSE", args.id)) {
        throw new ToolError(
          "Cursul are înscrieri active: sportul, locația, moneda și prețul nu se mai pot schimba.",
          "LOCKED",
        );
      }
      if (!Object.keys(next).length) throw new ToolError("Nu ai dat niciun câmp de schimbat.", "INVALID");
      const { error } = await ctx.db.from("courses").update(next).eq("id", args.id).select("id").single();
      if (error) throw fromDb(error);
      const sessions = await regenerateCourseOccurrences(
        ctx,
        args.id,
        (next.recurrence_rule ?? current.recurrence_rule) as string,
      );
      return { id: args.id, updated: Object.keys(next), sessionsInHorizon: sessions };
    },
  }),
  defineTool({
    name: "set_course_active",
    title: "Publică sau ascunde un curs",
    description: "active=false ascunde cursul de părinți fără să-l șteargă.",
    input: z.object({ id: id("cursului"), active: z.boolean() }),
    kind: "destructive",
    roles: ["COACH", "CLUB"],
    run: async ({ id: courseId, active }, ctx) => {
      if (active) {
        const course = await readCourse(ctx, courseId);
        if (!course.hero_photo_storage_path) {
          throw new ToolError("Cursul nu are poză principală. Adaug-o cu set_offer_hero_photo înainte să-l publici.", "NO_HERO");
        }
      }
      const { data, error } = await ctx.db.from("courses").update({ active }).eq("id", courseId)
        .select("id, name, active").single();
      if (error) throw fromDb(error);
      return data;
    },
  }),
  defineTool({
    name: "delete_course",
    title: "Șterge un curs",
    description: "Șterge definitiv un curs fără istoric. Un curs cu înscrieri sau prezențe nu se șterge; dezactivează-l.",
    input: z.object({ id: id("cursului") }),
    kind: "destructive",
    roles: ["COACH", "CLUB"],
    run: ({ id: courseId }, ctx) => deleteOffer(ctx, "courses", courseId),
  }),
  defineTool({
    name: "set_course_packages",
    title: "Pachetele unui curs",
    description: "Înlocuiește pachetele de ședințe ale cursului (maxim 4). Trimite id-ul pachetelor pe care le păstrezi.",
    input: z.object({ courseId: id("cursului"), packages: packagesInput }),
    kind: "write",
    roles: ["COACH", "CLUB"],
    run: async ({ courseId, packages }, ctx) => ({ id: courseId, packages: await savePackages(ctx, courseId, packages) }),
  }),
];

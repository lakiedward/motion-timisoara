import { z } from "npm:zod@4.3.6";
import type { ToolContext } from "../context.ts";
import { defineTool } from "../lib/define.ts";
import { fromDb, ToolError } from "../lib/errors.ts";
import { civilDateInZone } from "../lib/occurrences.ts";
import { id, requireClubIfClub } from "./shared.ts";

const ATTENDANCE_MESSAGES: Record<string, string> = {
  MANUAL_OVERRIDE: "Prezența a fost modificată manual. Verifică în catalog.",
  NO_REMAINING_SESSIONS: "Copilul nu mai are ședințe disponibile. Părintele cumpără un pachet nou din Înscrieri.",
  PACKAGE_EXPIRED: "Pachetul copilului a expirat. Părintele cumpără un pachet nou din Înscrieri.",
  PACKAGE_NOT_STARTED: "Pachetul copilului începe după data ședinței, nu acoperă ședința aceasta.",
  NOT_ENROLLED: "Copilul nu are o înscriere activă.",
  FORBIDDEN: "Nu ai acces la această ședință.",
  TOO_EARLY: "Pontajul se deschide cu o oră înainte de ședință.",
  AMBIGUOUS_ENROLLMENT: "Există mai multe înscrieri active. Contactează administratorul.",
};

const SESSION_LIMIT = 100;

export type DatedPackage = { sessions: number; sessions_used: number; valid_from: string; valid_until: string };

export function sessionsAvailable(remaining: number | null, packages: DatedPackage[] | null, sessionDate: string): number {
  const dated = (packages ?? [])
    .filter((p) => p.valid_from <= sessionDate && sessionDate <= p.valid_until)
    .reduce((sum, p) => sum + (p.sessions - p.sessions_used), 0);
  return Math.max(remaining ?? 0, 0) + dated;
}

function ageOn(birthDate: string | null, on: Date): number | null {
  if (!birthDate) return null;
  const [y, m, d] = birthDate.split("-").map(Number);
  let age = on.getUTCFullYear() - y;
  if (on.getUTCMonth() + 1 < m || (on.getUTCMonth() + 1 === m && on.getUTCDate() < d)) age--;
  return age;
}

async function counts(ctx: ToolContext, courseIds: string[], occurrenceIds: string[]) {
  const [enrollments, attendance] = await Promise.all([
    courseIds.length
      ? ctx.db.from("enrollments").select("entity_id").eq("kind", "COURSE").eq("status", "ACTIVE").in("entity_id", courseIds)
      : Promise.resolve({ data: [], error: null }),
    occurrenceIds.length
      ? ctx.db.from("attendance").select("occurrence_id").in("occurrence_id", occurrenceIds)
      : Promise.resolve({ data: [], error: null }),
  ]);
  if (enrollments.error) throw fromDb(enrollments.error);
  if (attendance.error) throw fromDb(attendance.error);
  const tally = (rows: Record<string, string>[], key: string) => {
    const map = new Map<string, number>();
    for (const row of rows) map.set(row[key], (map.get(row[key]) ?? 0) + 1);
    return map;
  };
  return {
    enrolled: tally((enrollments.data ?? []) as Record<string, string>[], "entity_id"),
    marked: tally((attendance.data ?? []) as Record<string, string>[], "occurrence_id"),
  };
}

export const sessionTools = [
  defineTool({
    name: "list_sessions",
    title: "Ședințele cursurilor",
    description:
      "Ședințele viitoare (direction=upcoming) sau trecute (direction=past) ale cursurilor tale, cu numărul de copii înscriși și de prezențe notate.",
    input: z.object({
      direction: z.enum(["upcoming", "past"]).default("upcoming"),
      courseId: id("cursului, ca să vezi doar unul").optional(),
      limit: z.number().int().min(1).max(SESSION_LIMIT).default(30),
    }),
    kind: "read",
    roles: ["COACH", "CLUB"],
    run: async ({ direction, courseId, limit }, ctx) => {
      const clubId = requireClubIfClub(ctx);
      const nowIso = ctx.now().toISOString();
      let query = ctx.db.from("course_occurrences")
        .select("id, starts_at, ends_at, course:courses!inner(id, name, coach_id, club_id, location:locations(name))");
      query = clubId ? query.eq("course.club_id", clubId) : query.eq("course.coach_id", ctx.userId);
      if (courseId) query = query.eq("course_id", courseId);
      query = direction === "upcoming"
        ? query.gte("starts_at", nowIso).order("starts_at", { ascending: true })
        : query.lt("starts_at", nowIso).order("starts_at", { ascending: false });
      const { data, error } = await query.limit(limit);
      if (error) throw fromDb(error);
      type Row = { id: string; starts_at: string; ends_at: string; course: { id: string; name: string; location: { name: string } | null } };
      const rows = (data ?? []) as unknown as Row[];
      const { enrolled, marked } = await counts(ctx, [...new Set(rows.map((r) => r.course.id))], rows.map((r) => r.id));
      return {
        sessions: rows.map((r) => ({
          occurrenceId: r.id,
          startsAt: r.starts_at,
          endsAt: r.ends_at,
          courseId: r.course.id,
          courseName: r.course.name,
          location: r.course.location?.name ?? null,
          enrolled: enrolled.get(r.course.id) ?? 0,
          marked: marked.get(r.id) ?? 0,
        })),
      };
    },
  }),
  defineTool({
    name: "get_session_roster",
    title: "Copiii de la o ședință",
    description:
      "Copiii cu înscriere activă la cursul ședinței și prezența notată (PRESENT, ABSENT sau nemarcat). Doar nume, vârstă și ședințe rămase; datele medicale și contactele rămân pe site.",
    input: z.object({ occurrenceId: id("ședinței (din list_sessions)") }),
    kind: "read",
    roles: ["COACH", "CLUB"],
    run: async ({ occurrenceId }, ctx) => {
      const { data: occ, error: occError } = await ctx.db.from("course_occurrences")
        .select("id, course_id, starts_at").eq("id", occurrenceId).maybeSingle();
      if (occError) throw fromDb(occError);
      if (!occ) throw new ToolError("Ședința nu există sau nu ai acces la ea.", "NOT_FOUND");
      const session = occ as { id: string; course_id: string; starts_at: string };
      const [enrollments, attendance] = await Promise.all([
        ctx.db.from("enrollments").select(
          "remaining_sessions, child:children(id, name, birth_date), monthly_packages:enrollment_monthly_packages(sessions, sessions_used, valid_from, valid_until)",
        )
          .eq("kind", "COURSE").eq("entity_id", session.course_id).eq("status", "ACTIVE"),
        ctx.db.from("attendance").select("child_id, status").eq("occurrence_id", occurrenceId),
      ]);
      if (enrollments.error) throw fromDb(enrollments.error);
      if (attendance.error) throw fromDb(attendance.error);
      const marks = new Map(((attendance.data ?? []) as { child_id: string; status: string }[]).map((a) => [a.child_id, a.status]));
      type Row = {
        remaining_sessions: number | null;
        child: { id: string; name: string; birth_date: string | null } | null;
        monthly_packages: DatedPackage[] | null;
      };
      const startsAt = new Date(session.starts_at);
      const sessionDate = civilDateInZone(startsAt);
      return {
        occurrenceId,
        courseId: session.course_id,
        startsAt: session.starts_at,
        children: ((enrollments.data ?? []) as unknown as Row[]).filter((r) => r.child).map((r) => ({
          childId: r.child!.id,
          name: r.child!.name,
          age: ageOn(r.child!.birth_date, startsAt),
          remainingSessions: sessionsAvailable(r.remaining_sessions, r.monthly_packages, sessionDate),
          status: marks.get(r.child!.id) ?? null,
        })).sort((a, b) => a.name.localeCompare(b.name, "ro")),
      };
    },
  }),
  defineTool({
    name: "record_attendance",
    title: "Notează prezența",
    description:
      "Notează prezența la o ședință de curs: un copil (childId) cu PRESENT, ABSENT sau null (șterge nota), ori mai mulți copii prezenți deodată (childIds, doar cei nemarcați). Prezența consumă ședințe din pachet, ca pe site.",
    input: z.object({
      occurrenceId: id("ședinței"),
      childId: id("copilului").optional(),
      childIds: z.array(z.string().uuid()).min(1).max(200).optional(),
      status: z.enum(["PRESENT", "ABSENT"]).nullable().default("PRESENT"),
    }),
    kind: "write",
    roles: ["COACH", "CLUB"],
    run: async ({ occurrenceId, childId, childIds, status }, ctx) => {
      if (!!childId === !!childIds) throw new ToolError("Dă fie childId, fie childIds.", "INVALID");
      if (childIds && status !== "PRESENT") throw new ToolError("Mai mulți copii deodată se pot marca doar prezenți.", "INVALID");
      const body = childId
        ? { requestId: crypto.randomUUID(), occurrenceId, childId, status }
        : { requestId: crypto.randomUUID(), occurrenceId, childIds, onlyUnmarked: true, status: "PRESENT" };
      let data: { success?: boolean; outcome?: string; code?: string; message?: string } | null;
      try {
        data = await ctx.invoke("record-attendance", body) as typeof data;
      } catch (error) {
        const code = (error as { code?: string }).code ?? "";
        if (ATTENDANCE_MESSAGES[code]) throw new ToolError(ATTENDANCE_MESSAGES[code], code);
        throw error;
      }
      if (data?.success !== true) {
        const code = data?.code ?? "ATTENDANCE";
        throw new ToolError(ATTENDANCE_MESSAGES[code] ?? data?.message ?? "Nu am putut salva prezența.", code);
      }
      return { occurrenceId, outcome: data.outcome };
    },
  }),
  defineTool({
    name: "get_activity_roster",
    title: "Copiii de la o activitate",
    description: "Copiii cu înscriere activă la o activitate și prezența lor. Doar nume și vârstă.",
    input: z.object({ activityId: id("activității") }),
    kind: "read",
    roles: ["COACH", "CLUB"],
    run: async ({ activityId }, ctx) => {
      if (ctx.role === "CLUB") {
        const { data, error } = await ctx.db.rpc("activity_attendance_roster", { p_activity_id: activityId });
        if (error) throw fromDb(error);
        return {
          children: ((data ?? []) as { child_id: string; child_name: string; child_birth_date: string | null; status: string | null }[])
            .map((r) => ({ childId: r.child_id, name: r.child_name, age: ageOn(r.child_birth_date, ctx.now()), status: r.status })),
        };
      }
      const [enrollments, attendance] = await Promise.all([
        ctx.db.from("enrollments").select("child:children(id, name, birth_date)")
          .eq("kind", "ACTIVITY").eq("entity_id", activityId).eq("status", "ACTIVE"),
        ctx.db.from("activity_attendance").select("child_id, status").eq("activity_id", activityId),
      ]);
      if (enrollments.error) throw fromDb(enrollments.error);
      if (attendance.error) throw fromDb(attendance.error);
      const marks = new Map(((attendance.data ?? []) as { child_id: string; status: string }[]).map((a) => [a.child_id, a.status]));
      type Row = { child: { id: string; name: string; birth_date: string | null } | null };
      return {
        children: ((enrollments.data ?? []) as unknown as Row[]).flatMap((r) => r.child ? [r.child] : []).map((c) => ({
          childId: c.id,
          name: c.name,
          age: ageOn(c.birth_date, ctx.now()),
          status: marks.get(c.id) ?? null,
        })),
      };
    },
  }),
  defineTool({
    name: "record_activity_attendance",
    title: "Notează prezența la o activitate",
    description: "Notează copiii ca PRESENT, ABSENT sau null (șterge nota) la o activitate.",
    input: z.object({
      activityId: id("activității"),
      childIds: z.array(z.string().uuid()).min(1).max(500),
      status: z.enum(["PRESENT", "ABSENT"]).nullable(),
      onlyUnmarked: z.boolean().default(false).describe("true = nu schimbă copiii deja marcați."),
    }),
    kind: "write",
    roles: ["COACH", "CLUB"],
    run: async ({ activityId, childIds, status, onlyUnmarked }, ctx) => {
      const { data, error } = await ctx.db.rpc("record_activity_attendance", {
        p_activity_id: activityId,
        p_child_ids: childIds,
        p_status: status,
        p_only_unmarked: onlyUnmarked,
      });
      if (error) {
        const message = ATTENDANCE_MESSAGES[error.message ?? ""];
        if (message) throw new ToolError(message, error.message);
        throw fromDb(error, "Nu am putut salva prezența.");
      }
      return { id: activityId, changed: data ?? 0 };
    },
  }),
  defineTool({
    name: "get_entrance_code",
    title: "Codul de intrare",
    description: "Codul de intrare al antrenorului, pe care părinții îl scanează la sosire.",
    input: z.object({}),
    kind: "read",
    roles: ["COACH"],
    run: async (_args, ctx) => {
      const { data, error } = await ctx.db.rpc("get_coach_entrance_code", {});
      if (error) throw fromDb(error);
      return data;
    },
  }),
  defineTool({
    name: "rotate_entrance_code",
    title: "Cod de intrare nou",
    description: "Generează un cod de intrare nou; cel vechi nu mai funcționează (afișele tipărite trebuie înlocuite).",
    input: z.object({}),
    kind: "destructive",
    roles: ["COACH"],
    run: async (_args, ctx) => {
      const { data, error } = await ctx.db.rpc("rotate_coach_entrance_code", {});
      if (error) throw fromDb(error);
      return data;
    },
  }),
];

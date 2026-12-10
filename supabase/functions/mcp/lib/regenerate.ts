import type { ToolContext } from "../context.ts";
import { fromDb, ToolError } from "./errors.ts";
import { generateOccurrenceSlots, parseRuleForGeneration } from "./occurrences.ts";

export async function regenerateCourseOccurrences(
  ctx: ToolContext,
  courseId: string,
  recurrenceRule: string,
): Promise<number> {
  const now = ctx.now();
  let desired;
  try {
    desired = generateOccurrenceSlots(parseRuleForGeneration(recurrenceRule), now);
  } catch (error) {
    throw new ToolError(error instanceof Error ? error.message : "Programul cursului nu este valid.", "INVALID");
  }
  const desiredStarts = new Set(desired.map((slot) => slot.startsAt.toISOString()));

  const { data: future, error: futureError } = await ctx.db
    .from("course_occurrences")
    .select("id, starts_at")
    .eq("course_id", courseId)
    .gt("starts_at", now.toISOString());
  if (futureError) throw fromDb(futureError);
  const futureRows = (future ?? []) as { id: string; starts_at: string }[];

  const withAttendance = new Set<string>();
  if (futureRows.length) {
    const { data: attendance, error } = await ctx.db
      .from("attendance")
      .select("occurrence_id")
      .in("occurrence_id", futureRows.map((row) => row.id));
    if (error) throw fromDb(error);
    for (const row of (attendance ?? []) as { occurrence_id: string }[]) withAttendance.add(row.occurrence_id);
  }

  const existing = new Set(futureRows.map((row) => new Date(row.starts_at).toISOString()));
  const toInsert = desired
    .filter((slot) => !existing.has(slot.startsAt.toISOString()))
    .map((slot) => ({
      course_id: courseId,
      starts_at: slot.startsAt.toISOString(),
      ends_at: slot.endsAt.toISOString(),
    }));
  if (toInsert.length) {
    const { error } = await ctx.db.from("course_occurrences").insert(toInsert);
    if (error) throw fromDb(error, "Nu am putut genera ședințele cursului.");
  }

  const toDelete = futureRows
    .filter((row) => !withAttendance.has(row.id) && !desiredStarts.has(new Date(row.starts_at).toISOString()))
    .map((row) => row.id);
  if (toDelete.length) {
    const { error } = await ctx.db.from("course_occurrences").delete().in("id", toDelete);
    if (error) throw fromDb(error, "Nu am putut actualiza ședințele cursului.");
  }
  return desired.length;
}

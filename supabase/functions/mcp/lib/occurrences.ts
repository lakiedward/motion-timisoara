export const COURSE_TIME_ZONE = "Europe/Bucharest";
export const OCCURRENCE_HORIZON_WEEKS = 8;

export type DaySchedule = { start: string; end: string };
export type RecurrenceRule = { daySchedules: Record<string, DaySchedule> };
export type ProgramDay = { weekday: number; start: string; end: string };
export type OccurrenceSlot = { startsAt: Date; endsAt: Date };

const TIME_RE = /^([01]\d|2[0-3]):([0-5]\d)(?::([0-5]\d))?$/;

export function normalizeTime(value: string): string {
  const match = value.trim().match(TIME_RE);
  return match ? `${match[1]}:${match[2]}` : "";
}

function minutes(value: string): number | null {
  const normalized = normalizeTime(value);
  if (!normalized) return null;
  const [h, m] = normalized.split(":").map(Number);
  return h * 60 + m;
}

export function isEndAfterStart(start: string, end: string): boolean {
  const a = minutes(start);
  const b = minutes(end);
  return a != null && b != null && b > a;
}

export function programToRule(program: ProgramDay[]): string {
  const daySchedules: Record<string, DaySchedule> = {};
  for (const day of [...program].sort((a, b) => a.weekday - b.weekday)) {
    if (!Number.isInteger(day.weekday) || day.weekday < 1 || day.weekday > 7) {
      throw new Error("Ziua din program trebuie să fie între 1 (luni) și 7 (duminică).");
    }
    if (daySchedules[String(day.weekday)]) {
      throw new Error(`Ziua ${day.weekday} apare de două ori în program.`);
    }
    const start = normalizeTime(day.start);
    const end = normalizeTime(day.end);
    if (!start || !end || !isEndAfterStart(start, end)) {
      throw new Error(`Program invalid pentru ziua ${day.weekday}: ora de sfârșit trebuie să fie după cea de început.`);
    }
    daySchedules[String(day.weekday)] = { start, end };
  }
  if (!Object.keys(daySchedules).length) {
    throw new Error("Selectează cel puțin o zi și completează orele.");
  }
  return JSON.stringify({ daySchedules });
}

export function ruleToProgram(raw: string | null | undefined): ProgramDay[] {
  if (!raw?.trim()) return [];
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return [];
  }
  const root = (parsed ?? {}) as Record<string, unknown>;
  const node = root.daySchedules;
  const days: ProgramDay[] = [];
  if (node && typeof node === "object" && !Array.isArray(node)) {
    for (const [key, value] of Object.entries(node as Record<string, unknown>)) {
      const weekday = Number(key);
      const slot = value as Record<string, unknown> | null;
      const start = typeof slot?.start === "string" ? normalizeTime(slot.start) : "";
      const end = typeof slot?.end === "string" ? normalizeTime(slot.end) : "";
      if (weekday >= 1 && weekday <= 7 && Number.isInteger(weekday) && start && end) {
        days.push({ weekday, start, end });
      }
    }
    return days.sort((a, b) => a.weekday - b.weekday);
  }
  const shared = {
    start: typeof root.start === "string" ? normalizeTime(root.start) : "",
    end: typeof root.end === "string" ? normalizeTime(root.end) : "",
  };
  if (Array.isArray(root.days) && shared.start && shared.end) {
    for (const entry of root.days) {
      const weekday = Number(entry);
      if (Number.isInteger(weekday) && weekday >= 1 && weekday <= 7) days.push({ weekday, ...shared });
    }
  }
  return days.sort((a, b) => a.weekday - b.weekday);
}

export function parseRuleForGeneration(raw: string): RecurrenceRule {
  return JSON.parse(programToRule(ruleToProgram(raw))) as RecurrenceRule;
}

function pad(value: number): string {
  return String(value).padStart(2, "0");
}

function zoneParts(instant: Date, timeZone: string) {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    hourCycle: "h23",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  }).formatToParts(instant);
  const map: Record<string, string> = {};
  for (const part of parts) if (part.type !== "literal") map[part.type] = part.value;
  return {
    year: Number(map.year),
    month: Number(map.month),
    day: Number(map.day),
    hour: map.hour === "24" ? 0 : Number(map.hour),
    minute: Number(map.minute),
    second: Number(map.second),
  };
}

function zoneOffsetMs(instantMs: number, timeZone: string): number {
  const p = zoneParts(new Date(instantMs), timeZone);
  return Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second) - instantMs;
}

export function civilDateInZone(instant: Date, timeZone = COURSE_TIME_ZONE): string {
  const p = zoneParts(instant, timeZone);
  return `${p.year}-${pad(p.month)}-${pad(p.day)}`;
}

function addCivilDays(isoDate: string, days: number): string {
  const [y, m, d] = isoDate.split("-").map(Number);
  const utc = new Date(Date.UTC(y, m - 1, d + days));
  return `${utc.getUTCFullYear()}-${pad(utc.getUTCMonth() + 1)}-${pad(utc.getUTCDate())}`;
}

function isoWeekday(isoDate: string): number {
  const [y, m, d] = isoDate.split("-").map(Number);
  const js = new Date(Date.UTC(y, m - 1, d)).getUTCDay();
  return js === 0 ? 7 : js;
}

export function zonedCivilTimeToUtc(isoDate: string, time: string, timeZone = COURSE_TIME_ZONE): Date {
  const [y, m, d] = isoDate.split("-").map(Number);
  const [h, min] = normalizeTime(time).split(":").map(Number);
  const wanted = Date.UTC(y, m - 1, d, h, min, 0);
  const offset = zoneOffsetMs(wanted, timeZone);
  let instant = wanted - offset;
  const adjusted = zoneOffsetMs(instant, timeZone);
  if (adjusted !== offset) instant = wanted - adjusted;
  return new Date(instant);
}

export function generateOccurrenceSlots(
  rule: RecurrenceRule,
  now: Date,
  timeZone = COURSE_TIME_ZONE,
  horizonWeeks = OCCURRENCE_HORIZON_WEEKS,
): OccurrenceSlot[] {
  const startDate = civilDateInZone(now, timeZone);
  const endDate = addCivilDays(startDate, horizonWeeks * 7);
  const slots: OccurrenceSlot[] = [];
  for (let cursor = startDate; cursor <= endDate; cursor = addCivilDays(cursor, 1)) {
    const slot = rule.daySchedules[String(isoWeekday(cursor))];
    if (!slot) continue;
    const startsAt = zonedCivilTimeToUtc(cursor, slot.start, timeZone);
    const endsAt = zonedCivilTimeToUtc(cursor, slot.end, timeZone);
    if (startsAt.getTime() > now.getTime()) slots.push({ startsAt, endsAt });
  }
  return slots;
}

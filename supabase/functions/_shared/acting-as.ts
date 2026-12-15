export type ActingAs = "coach" | "club";

export type ActingSubject = "coach" | "club" | "forbidden";

export const ACTING_AS_MESSAGES = {
  INVALID_REQUEST: "Contul ales pentru această acțiune nu este valid.",
  CLUB_NOT_OWNED: "Contul tău nu deține un club. Creează mai întâi clubul.",
  CLUB_CANNOT_ACT_AS_COACH: "Un cont de club nu poate lucra ca antrenor.",
} as const;

export function readActingAs(value: unknown): ActingAs | undefined | null {
  if (value === undefined) return undefined;
  return value === "coach" || value === "club" ? value : null;
}

export function actingSubject(
  role: string | null | undefined,
  as: ActingAs | undefined,
): ActingSubject {
  if (role === "CLUB") return as === "coach" ? "forbidden" : "club";
  if (role === "COACH") return as === "club" ? "club" : "coach";
  return "forbidden";
}

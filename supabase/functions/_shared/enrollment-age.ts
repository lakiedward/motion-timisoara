import { bucharestToday } from "./course-package.ts";

export interface EnrollmentAgeRange {
  age_from: number | null;
  age_to: number | null;
}

export function enrollmentAgeReason(
  range: EnrollmentAgeRange,
  participant: { name: string; birth_date: string | null },
  today = bucharestToday(new Date()),
): string | null {
  const birthDate = participant.birth_date;
  if (!birthDate || !/^\d{4}-\d{2}-\d{2}$/.test(birthDate) || birthDate > today) {
    return `Data nașterii pentru ${participant.name} lipsește sau nu este validă.`;
  }
  const years = Number(today.slice(0, 4)) - Number(birthDate.slice(0, 4));
  const age = today.slice(5) < birthDate.slice(5) ? years - 1 : years;
  const min = range.age_from ?? 0;
  const max = Math.min(range.age_to ?? 25, 25);
  if (age < min) return `Vârsta minimă pentru ${participant.name} este de ${min} ${min >= 20 ? "de ani" : "ani"}.`;
  if (age > max) return `Vârsta maximă pentru ${participant.name} este de ${max} ${max >= 20 ? "de ani" : "ani"}.`;
  return null;
}

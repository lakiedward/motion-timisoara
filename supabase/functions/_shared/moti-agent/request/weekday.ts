import { fold } from "./text.ts";

const forms: Record<string, RegExp> = {
  luni: /\blun(?:i|ea|ile)\b/,
  marti: /\bmart(?:i|ea|ile)\b/,
  miercuri: /\bmiercur(?:i|ea|ile)\b/,
  joi: /\bjo(?:i|ia|ile)\b/,
  vineri: /\bviner(?:i|ea|ile)\b/,
  sambata: /\bsamb(?:ata|ete|etele|etei)\b/,
  duminica: /\bduminic(?:a|i|ile|ii)\b/,
};
const before =
  /(?:\b(?:din|de|de pe|in loc de|in locul zilei de|era|e acum|acum e)|\b(?:nu|fara|nici)(?:\s+(?:mai|pe|in|e|este))*)\s+$/;

export const mentionsDay = (text: string, day: string) =>
  forms[fold(day)]?.test(fold(text)) ?? false;
export const mentionsAnyDay = (text: string) =>
  Object.values(forms).some((form) => form.test(text));

function daysIn(message: string) {
  const text = fold(message);
  return Object.entries(forms).flatMap(([name, form]) =>
    [...text.matchAll(new RegExp(form, "g"))].map((match) => ({
      name,
      kept: !before.test(text.slice(0, match.index)),
      ofOffer: ofDay.test(text.slice(0, match.index)),
    }))
  );
}
export const severalDays = (message: string) =>
  new Set(daysIn(message).filter((d) => d.kept).map((d) => d.name)).size > 1;

export function chosenDay(message: string, day: string, creating: boolean) {
  const found = daysIn(message);
  const days = new Set(found.map((d) => d.name));
  const wanted = new Set(found.filter((d) => d.kept).map((d) => d.name));
  const only = wanted.size || !creating ? wanted : days;
  return only.size === 1 && only.has(fold(day));
}

export const weekdayNumber = (day: string) =>
  Object.keys(forms).indexOf(fold(day)) + 1;

export const weekdays = [
  "luni",
  "marți",
  "miercuri",
  "joi",
  "vineri",
  "sâmbătă",
  "duminică",
] as const;
const ofDay =
  /\b(?:curs|cursul|grupa|grupe|antrenament|antrenamentul|activitate|activitatea)(?:\s+(?!(?:nu|fara|la|in|pe)\b)[a-z]+){0,3}\s+de\s+$/;
export function onlyDay(message: string, creating = false): string | undefined {
  const days = daysIn(message);
  const wanted = days.filter((d) => d.kept || creating && d.ofOffer);
  const kept = [...new Set(wanted.map((d) => d.name))];
  return kept.length === 1
    ? weekdays.find((day) => fold(day) === kept[0])
    : undefined;
}
export function dayQuote(
  message: string,
  day: string,
  creating = false,
): string | undefined {
  const text = fold(message);
  for (const match of text.matchAll(new RegExp(forms[fold(day)], "g"))) {
    const lead = text.slice(0, match.index);
    if (!before.test(lead) || creating && ofDay.test(lead)) {
      return message.normalize("NFC").slice(
        match.index,
        match.index + match[0].length,
      );
    }
  }
}

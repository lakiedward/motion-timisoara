import { described, fold } from "./text.ts";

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
  /(?:\b(?:din|de|de pe|in loc de|in locul zilei de|pana|pana la|pana pe|era|e acum|acum e)|\b(?:nu|fara|nici)(?:\s+(?:mai|pe|in|e|este|vreau|vrem|doar|numai|de))*)\s+$/;

const months =
  /(?<![:.\d])(?<!\b(?:la|ora|orele)\s)\b(?:\d{1,2}|doua|trei|patru|cinci|sase|sapte|opt|zece|cateva|multe|primele)\s+(?:de\s+)?$/;
const anyForm = `(?:${
  Object.values(forms).map((form) => form.source).join("|")
})`;
const range = new RegExp(
  `${anyForm}\\s*(?:[-–—]|(?:si\\s+)?pana\\s+(?:(?:la|pe|in)\\s+)?)\\s*${anyForm}`,
  "g",
);
const starting = /\bincep(?:e|em|and|ut|erea|ere)?\s+(?:de\s+|pe\s+|din\s+)?$/;
const asides =
  /[^,.;:!?\n]*\b(?:inscri\w*|plat(?:a|esc|esti|iti|ile)|rezerv\w*|termen\w*|inchis\w*|liber\w*|pauza|excep\w*|afara\s+de|odihn\w*|raspund\w*|sunati?|suna)\b[^,.;!?\n]*/g;
function dayText(message: string) {
  let text = fold(message);
  const about = described(message);
  if (about) {
    text = text.slice(0, about.start) + ".".repeat(about.end - about.start) +
      text.slice(about.end);
  }
  return [asides, range].reduce(
    (rest, pattern) => rest.replace(pattern, (part) => ".".repeat(part.length)),
    text,
  );
}

export const mentionsDay = (text: string, day: string) =>
  forms[fold(day)]?.test(fold(text)) ?? false;
export const mentionsAnyDay = (text: string) =>
  Object.values(forms).some((form) => form.test(text));

function daysIn(message: string) {
  const text = dayText(message);
  return Object.entries(forms).flatMap(([name, form]) =>
    [...text.matchAll(new RegExp(form, "g"))].filter((match) => {
      const lead = text.slice(0, match.index);
      return !starting.test(lead) && !(name === "luni" && months.test(lead));
    }).map((match) => ({
      name,
      kept: !before.test(text.slice(0, match.index)),
      ofOffer: ofDay.test(text.slice(0, match.index)),
    }))
  );
}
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
  const text = dayText(message);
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

import { looksSensitive } from "../moti/privacy.ts";
import { stopReason, stopReply } from "./offer-guard.ts";
import { fold } from "./request/text.ts";
import { CAPACITY_MAX, parseOfferDate } from "./chat-draft.ts";

const MEDICAL_OR_SECRET_RE =
  /\b(?:hiv|sida|diabet\w*|astm\w*|autis\w*|alergi\w*|diagnostic\w*|bolnav\w*|boala|boli|sindrom\w*|epilep\w*|insulin\w*|handicap\w*|dizabil\w*|cancer\w*|scolioz\w*|celiac\w*|adhd|tratament\w*|medicament\w*|spital\w*|fractur\w*|gravid\w*|anxiet\w*|depres\w*|psiholog\w*|terapi\w*|cnp|parol\w*|iban|buletin\w*|whatsapp|telefon\w*|email\w*|domicili\w*|locuiesc\w*|card\s+\d{4})\b/i;
const CONTACT_PROSE_RE =
  /[^\s@]+@[^\s@]+\.[a-z]{2,}|(?:\+40|\b0040|\b0)\s?7\d{2}(?:[\s.-]?\d{3}){2}\b|\b\d{4}(?:[\s-]?\d{4}){2,3}\b|\bRO\s?\d{2}\s?[A-Z]{4}(?:\s?[A-Z0-9]{4}){4}\b|\b[1-8]\d{2}(?:0[1-9]|1[0-2])(?:0[1-9]|[12]\d|3[01])\d{6}\b/i;
const TITLE_QUOTES_RE = /[„“"«]([^"”»“]+)[”"»“]/;
const DATE_RE = /\b(?:\d{4}-\d\d-\d\d|\d{1,2}[./-]\d{1,2}[./-]\d{4})\b/g;
const UNSUPPORTED_RE =
  /\b(?:euro?|usd|avans\w*|pachete?|cash|numerar)\b|[%€$]/;

const MONTH_MAP: Record<string, string> = {
  ianuarie: "01",
  februarie: "02",
  martie: "03",
  aprilie: "04",
  mai: "05",
  iunie: "06",
  iulie: "07",
  august: "08",
  septembrie: "09",
  octombrie: "10",
  noiembrie: "11",
  decembrie: "12",
};
const RO_DATE_RANGE_RE = new RegExp(
  `\\b(\\d{1,2})\\s*(?:-|–|—|pana\\s+la)\\s*(\\d{1,2})\\s+(${
    Object.keys(MONTH_MAP).join("|")
  })\\s+(\\d{4})\\b`,
  "g",
);
const RO_SINGLE_DATE_RE = new RegExp(
  `\\b(\\d{1,2})\\s+(${Object.keys(MONTH_MAP).join("|")})\\s+(\\d{4})\\b`,
  "g",
);

export type ProsePart = { key: "description" | "rules"; value: string };

export function hasSensitiveMessage(message: string): boolean {
  const plain = fold(message);
  return looksSensitive(message) ||
    MEDICAL_OR_SECRET_RE.test(plain) ||
    CONTACT_PROSE_RE.test(message);
}

export function checkChatSafety(
  raw: string,
  structuredForGuard: string,
  prose?: ProsePart,
): string | null {
  if (hasSensitiveMessage(raw)) return stopReply.person;
  const flatStructured = structuredForGuard.replace(/\n/g, ", ").trim();
  if (flatStructured) {
    const stop = stopReason(flatStructured);
    if (stop) return stopReply[stop];
  }
  if (prose) {
    const withoutNewlines = prose.value.replace(/\s+/g, " ").trim();
    if (hasSensitiveMessage(withoutNewlines)) return stopReply.person;
    if (
      /\b(?:strada|bulevard\w*|bd\.?|calea|aleea)\s+[^,.;]*\d|\bap(?:artament\w*|\.)?\s*\d/i
        .test(fold(withoutNewlines))
    ) return stopReply.person;
  }
  return null;
}

export function stripDatesAndAges(
  text: string,
): { rest: string; dates: string[]; issue?: string } {
  const found: string[] = [];
  let working = text;
  for (const match of working.matchAll(RO_DATE_RANGE_RE)) {
    const [, d1, d2, month, year] = match;
    const mm = MONTH_MAP[month];
    const start = parseOfferDate(`${year}-${mm}-${d1}`);
    const end = parseOfferDate(`${year}-${mm}-${d2}`);
    if (!start || !end) {
      return {
        rest: working,
        dates: [],
        issue: "Scrie date valide, de exemplu 21.08.2030.",
      };
    }
    found.push(start, end);
    working = working.replace(match[0], " ");
  }
  for (const match of working.matchAll(RO_SINGLE_DATE_RE)) {
    const [, d, month, year] = match;
    const parsed = parseOfferDate(`${year}-${MONTH_MAP[month]}-${d}`);
    if (!parsed) {
      return {
        rest: working,
        dates: [],
        issue: "Scrie date valide, de exemplu 21.08.2030.",
      };
    }
    found.push(parsed);
    working = working.replace(match[0], " ");
  }
  const numericDates = working.match(DATE_RE) ?? [];
  for (const token of numericDates) {
    const parsed = parseOfferDate(token);
    if (!parsed) {
      return {
        rest: working,
        dates: [],
        issue: "Scrie date valide, de exemplu 21.08.2030.",
      };
    }
    found.push(parsed);
  }
  working = working.replace(DATE_RE, " ");
  if (found.length > 2) {
    return {
      rest: working,
      dates: [],
      issue: "Scrie cel mult două date: început și sfârșit.",
    };
  }
  return { rest: working, dates: found };
}

export function checkAmbiguousNumbers(
  structured: string,
): { issue?: string; unsupported?: string } {
  const q = fold(structured.replace(TITLE_QUOTES_RE, " "));
  if (UNSUPPORTED_RE.test(q)) {
    return {
      unsupported:
        "Pentru o singură ofertă scrie valori exacte, în lei, fără avans, pachete sau cash. Pentru alte opțiuni completează direct formularul.",
    };
  }
  const stripped = stripDatesAndAges(q);
  if (stripped.issue) return { issue: stripped.issue };
  const rest = stripped.rest;
  if (
    /(?:^|\s)-\s*\d+(?:[,.]\d+)?\s*(?:lei|ron|locuri)|\b(?:pret\w*|tarif\w*|locuri\w*|capacitate\w*)\s*(?:la|:|=|in)?\s*-\s*\d+|\d+[.,]\d{3,}\s*(?:lei|ron)|\d+\s*(?:-|–|—|\bsi\b|\bpana la\b|\bla\b|\bsau\b|\bori\b)\s*\d+\s*(?:lei|ron|locuri)/
      .test(rest)
  ) {
    return {
      issue:
        "Scrie un număr de locuri și un preț exact, de exemplu 12 locuri, 50 lei.",
    };
  }
  const withoutClocks = rest.replace(/\b[01]?\d:[0-5]\d\b/g, " ");
  if (/\d(?:\s+[.,]\s*|[.,]\s+)\d/.test(withoutClocks)) {
    return {
      issue:
        "Scrie suma fără spații lângă separatorul zecimal, de exemplu 29,90 lei.",
    };
  }
  if (
    /\b\d+\s+\d+\b(?!:)|\b\d+\s*[.,]\s*\d+\s*(?:de\s+)?(?:locuri|participanti|persoane)\b|\b(?:locuri\w*|capacitate\w*)\s*(?:la|:|=|in)?\s*\d+\s*[.,]\s*\d/
      .test(withoutClocks)
  ) {
    return {
      issue:
        "Scrie locurile ca număr întreg și sumele fără spații între cifre, de exemplu 12 locuri, 1200 lei.",
    };
  }
  const seats = [
    ...rest.matchAll(
      /(?<![-\d.,])\b(\d+)\s*(?:de )?(?:locuri|participanti|persoane)\b/g,
    ),
  ];
  const amounts = [
    ...rest.matchAll(
      /(?<![-\d.,])\b(\d+(?:[.,]\d{1,2})?)\s*(?:de )?(?:lei|ron)\b/g,
    ),
  ];
  const free = rest.match(/\b(?:gratis|gratuit\w*)\b/g) ?? [];
  const adults = /\badult\w*/.test(rest);
  const children = /\bcopii\w*/.test(rest);
  if (seats.length > 1 || amounts.length > 1) {
    return { issue: "Scrie o singură valoare pentru fiecare câmp." };
  }
  if (
    (free.length && amounts.length) || free.length > 1 || (adults && children)
  ) {
    return {
      issue:
        "Scrie separat tariful copiilor și pe cel al adulților, câte un mesaj pentru fiecare.",
    };
  }
  const seatCount = seats[0]?.[1] ??
    rest.match(/\b(?:capacitate\w*|locuri\w*)\s*(?:la|:|=|in)?\s*(\d+)\b/)?.[1];
  if (seatCount !== undefined && Number(seatCount) < 1) {
    return { issue: "Numărul de locuri trebuie să fie cel puțin 1." };
  }
  if (seatCount !== undefined && Number(seatCount) > CAPACITY_MAX) {
    return { issue: "Numărul de locuri este prea mare." };
  }
  return {};
}

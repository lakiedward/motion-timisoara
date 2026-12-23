import { readFields } from "./request/fields.ts";
import { sport as sportPattern } from "./request/neutral.ts";
import { fold } from "./request/text.ts";
import { onlyDay, weekdayNumber } from "./request/weekday.ts";
import {
  AGE_MAX,
  CAPACITY_MAX,
  CHAT_TEXT_LIMITS,
  type ChatOfferDraft,
  normalizeClock,
  type OfferKind,
  parseScaledAmount,
} from "./chat-draft.ts";
import { type ProsePart, stripDatesAndAges } from "./chat-guards.ts";

export {
  checkAmbiguousNumbers,
  checkChatSafety,
  hasSensitiveMessage,
  type ProsePart,
} from "./chat-guards.ts";

const TITLE_QUOTES_RE = /[„“"«]([^"”»“]+)[”"»“]/;
const PROSE_LABEL_RE =
  /\b(descrierea?|regulament(?:ul)?)(?:\s*[:=]\s*|\s+(?:(?:este|e|in|în)\s+)?|$)/iu;
const COACH_LABEL_RE =
  /\b(?:antrenor(?:ul)?\s*(?::|=|\b(?:este|e)\b)|(?:schimb[aă]|pune|seteaz[aă]|alege)\s+antrenor(?:ul)?\s+(?:in|în|pe|la|cu))\s*([^,.;!\n?]+?)(?=[,.;!\n?]|$|\s+(?:la|in|în|pe|cu|din|luni|mar[tț]i|miercuri|joi|vineri|s[aâ]mb[aă]t[aă]|duminic[aă]|sport\w*|locuri\w*|pre[tț]\w*|ora|orele|capacitate\w*|descrier\w*|regulament\w*)\b)/iu;
const COACH_PREFIX_RE = /\bantrenor(?:ul)?\s*(?::|=|\b(?:este|e)\b)\s*/i;
const RANGE_TIME_RE =
  /\b([01]?\d|2[0-3])(?::([0-5]\d))?\s*(?:-|–|—|pana la|la|si)\s*([01]?\d|2[0-3])(?::([0-5]\d))?\b/;
const SINGLE_TIME_RE =
  /\b(?:ora |la |incepe |termin[a] |pana la )?([01]?\d|2[0-3]):([0-5]\d)\b/;
const AGE_RANGE_PATTERNS = [
  /(?:\bvarst[aei](?:\s*[:=]|\s+de)?\s+)?(?<![\p{L}\d])(\d{1,2})\s*[-–—]\s*(\d{1,2})\s+(?:de\s+)?ani\b/giu,
  /(?:\bvarst[aei](?:\s*[:=]|\s+de)?\s+)?\bintre\s+(\d{1,2})\s+si\s+(\d{1,2})\s+(?:de\s+)?ani\b/giu,
];
const PERSONAL_BEFORE_AGE_RE =
  /\b(?:copilul|copila|fiul|fiica|baiatul|fata|elevul|eleva|are|au|implineste)\s*$/i;
const KIND_PATTERNS: Record<OfferKind, RegExp> = {
  camp: /\b(?:tabar\w*|taber\w*)\b/,
  course: /\b(?:curs(?!ant|a\b|e\b|ei\b|el)\w*|grup[ae]\w*|antrenament\w*)\b/,
  activity: /\b(?:activitat\w*|atelier\w*)\b/,
};
const FIELD_LABELS = {
  name: "nume(?:le)?|titlu(?:l)?|numit[ae]?|se cheama",
  location: "locati[ae]|locul|sala este",
  sport: "sport(?:ul)?",
} as const;

export type AgeExtraction = {
  cleaned: string;
  ageFrom?: number;
  ageTo?: number;
  issue?: string;
};
export type LocalExtraction = {
  fields: ChatOfferDraft;
  issue?: string;
  unsupported?: string;
  hasStructuredContent: boolean;
  foundKind?: OfferKind;
  namedKindConflict?: boolean;
  hasExplicitFree?: boolean;
  hasNumericSignal?: boolean;
  explicitCoachAttempt?: boolean;
};

export function splitProse(
  raw: string,
): { structured: string; prose?: ProsePart; issue?: string } {
  const source = raw.trim().normalize("NFC");
  const maskedTitles = source.replace(
    TITLE_QUOTES_RE,
    (m) => " ".repeat(m.length),
  );
  const match = PROSE_LABEL_RE.exec(maskedTitles);
  if (!match) return { structured: source };
  const key = /^d/i.test(match[1]) ? "description" : "rules";
  const value = source.slice(match.index + match[0].length).trim();
  const structured = source.slice(0, match.index).trim();
  if (!value) {
    return {
      structured,
      issue: "Scrie textul complet după denumirea câmpului.",
    };
  }
  const limit = CHAT_TEXT_LIMITS[key];
  if (value.length > limit) {
    return {
      structured,
      issue: key === "description"
        ? "Descrierea are peste 2000 de caractere. Scurteaz-o și trimite din nou."
        : "Regulamentul are peste 8000 de caractere. Scurteaz-l și trimite din nou.",
    };
  }
  return { structured, prose: { key, value } };
}

export function extractCoach(
  structured: string,
): { cleaned: string; coach?: string; issue?: string; attempted: boolean } {
  const maskedTitles = structured.replace(
    TITLE_QUOTES_RE,
    (m) => " ".repeat(m.length),
  );
  const match = COACH_LABEL_RE.exec(maskedTitles);
  if (!match) {
    return {
      cleaned: structured,
      attempted: COACH_PREFIX_RE.test(maskedTitles),
    };
  }
  const rawCoach = structured
    .slice(
      match.index + match[0].indexOf(match[1]),
      match.index + match[0].length,
    )
    .trim();
  const before = structured.slice(0, match.index).trimEnd().replace(
    /[,;]\s*$/,
    "",
  );
  const after = structured.slice(match.index + match[0].length).trimStart()
    .replace(/^[,;]\s*/, "");
  const cleaned = [before, after].filter(Boolean).join(", ");
  if (
    !rawCoach || rawCoach.length > CHAT_TEXT_LIMITS.coach ||
    /[\d@/:\\]|\p{C}/u.test(rawCoach)
  ) {
    return {
      cleaned,
      attempted: true,
      issue:
        "Scrie doar numele antrenorului din club, fără cifre sau date de contact.",
    };
  }
  return { cleaned, coach: rawCoach, attempted: true };
}

export function extractAgeRanges(structured: string): AgeExtraction {
  const normalized = fold(structured);
  const matches: Array<
    { start: number; end: number; from: number; to: number }
  > = [];
  for (const pattern of AGE_RANGE_PATTERNS) {
    for (const match of normalized.matchAll(pattern)) {
      const lead = normalized.slice(0, match.index);
      if (PERSONAL_BEFORE_AGE_RE.test(lead)) continue;
      matches.push({
        start: match.index,
        end: match.index + match[0].length,
        from: Number(match[1]),
        to: Number(match[2]),
      });
    }
  }
  if (!matches.length) return { cleaned: structured };
  const unique = matches.filter((m, idx) =>
    !matches.some((other, oIdx) =>
      oIdx !== idx && other.start <= m.start && other.end >= m.end &&
      (other.end - other.start > m.end - m.start || oIdx < idx)
    )
  );
  if (unique.length > 1) {
    return {
      cleaned: structured,
      issue:
        "Scrie un singur interval de vârstă pentru tabără, de exemplu 7–14 ani.",
    };
  }
  const picked = unique[0];
  if (picked.from < 0 || picked.to > AGE_MAX || picked.from > picked.to) {
    return {
      cleaned: structured,
      issue:
        "Intervalul de vârstă trebuie să fie între 0 și 25 de ani, de exemplu 7–14 ani.",
    };
  }
  const before = structured.slice(0, picked.start).trimEnd().replace(
    /[,;]\s*$/,
    "",
  );
  const after = structured.slice(picked.end).trimStart().replace(
    /^[,;]\s*/,
    "",
  );
  return {
    cleaned: [before, after].filter(Boolean).join(", "),
    ageFrom: picked.from,
    ageTo: picked.to,
  };
}

function readLabeled(
  s: string,
  key: keyof typeof FIELD_LABELS,
): string | undefined {
  const m = new RegExp(
    "\\b(?:" + FIELD_LABELS[key] + ")\\s*(?::|=|\\b(?:este|e|in)\\b|\\s)\\s*",
  ).exec(fold(s));
  if (!m) return undefined;
  const value = s.slice(m.index + m[0].length).split(/[,;\n]/)[0].trim();
  return value || undefined;
}

export function extractLocalChatFields(
  structured: string,
  previous: ChatOfferDraft | undefined,
  role: "CLUB" | "COACH",
  age: AgeExtraction,
  coachResult: { coach?: string; issue?: string; attempted: boolean },
  prose?: ProsePart,
): LocalExtraction {
  const fields: ChatOfferDraft = {};
  const source = structured.trim().normalize("NFC");
  if (coachResult.issue) {
    return {
      fields,
      issue: coachResult.issue,
      hasStructuredContent: !!source,
      explicitCoachAttempt: true,
    };
  }
  if (coachResult.coach) {
    if (role !== "CLUB") {
      return {
        fields,
        issue: "Antrenorul se alege doar din contul de club.",
        hasStructuredContent: !!source,
        explicitCoachAttempt: true,
      };
    }
    fields.coach = coachResult.coach;
  }
  if (prose) fields[prose.key] = prose.value;
  const q = fold(source.replace(TITLE_QUOTES_RE, " "));
  const foundKinds = (Object.keys(KIND_PATTERNS) as OfferKind[]).filter((k) =>
    KIND_PATTERNS[k].test(q)
  );
  if (foundKinds.length > 1) {
    return {
      fields,
      issue: "Ce creăm mai întâi? Alege curs, activitate sau tabără.",
      hasStructuredContent: !!source,
      namedKindConflict: true,
    };
  }
  const foundKind = foundKinds[0];
  if (foundKind && previous?.kind && foundKind !== previous.kind) {
    return {
      fields,
      issue: "Anulează întâi oferta curentă pentru a începe una de alt tip.",
      hasStructuredContent: !!source,
      namedKindConflict: true,
    };
  }
  const effectiveKind = foundKind ?? previous?.kind;
  if (foundKind) fields.kind = foundKind;
  if (age.issue) {
    return { fields, issue: age.issue, hasStructuredContent: !!source };
  }
  if (age.ageFrom !== undefined && age.ageTo !== undefined) {
    if (effectiveKind && effectiveKind !== "camp") {
      return {
        fields,
        issue:
          "Regulamentul și prețurile pe vârste sunt disponibile doar pentru tabără.",
        hasStructuredContent: !!source,
      };
    }
    fields.ageFrom = age.ageFrom;
    fields.ageTo = age.ageTo;
  }
  if (prose?.key === "rules" && effectiveKind && effectiveKind !== "camp") {
    return {
      fields,
      issue:
        "Regulamentul și prețurile pe vârste sunt disponibile doar pentru tabără.",
      hasStructuredContent: !!source,
    };
  }
  const parsed = readFields(source);
  const quotedName = source.match(TITLE_QUOTES_RE)?.[1]?.trim();
  const rawName = quotedName ||
    (parsed.name && source.slice(parsed.name.start, parsed.name.end).trim()) ||
    readLabeled(source, "name");
  if (rawName && rawName.length <= CHAT_TEXT_LIMITS.name) fields.name = rawName;
  const labeledPlace = readLabeled(source, "location") ??
    source.match(
      /\bla\s+((?:sala|bazin\w*|arena|teren\w*|complex\w*|parc\w*|stadion\w*|baza|centrul|clubul|hotel\w*|pensiunea)\s+[^,;\n]+?)(?=,|;|\n|$|\s+(?:cu|pe|din|luni|marți|miercuri|joi|vineri|sâmbătă|duminică|la ora|\d+\s+locuri)\b)/iu,
    )?.[1];
  if (labeledPlace && labeledPlace.trim().length <= CHAT_TEXT_LIMITS.location) {
    fields.location = labeledPlace.trim();
  } else if (parsed.location) {
    const candidate = source.slice(parsed.location.start, parsed.location.end)
      .trim();
    if (
      candidate && !/^\d/.test(candidate) &&
      candidate.length <= CHAT_TEXT_LIMITS.location
    ) fields.location = candidate;
  }
  if (effectiveKind !== "camp") {
    const labeledSport = readLabeled(source, "sport");
    if (labeledSport && labeledSport.length <= CHAT_TEXT_LIMITS.sport) {
      fields.sport = labeledSport;
    } else {
      const noTitles = fold(
        source.replace(TITLE_QUOTES_RE, (m) => " ".repeat(m.length)),
      );
      const sportMatch = new RegExp(`\\b${sportPattern}\\b`).exec(noTitles);
      if (sportMatch) {
        fields.sport = source.slice(
          sportMatch.index,
          sportMatch.index + sportMatch[0].length,
        );
      }
    }
  }
  const dateInfo = stripDatesAndAges(q);
  if (dateInfo.issue) {
    return { fields, issue: dateInfo.issue, hasStructuredContent: !!source };
  }
  const { dates, rest } = dateInfo;
  if (dates.length && effectiveKind === "course") {
    return {
      fields,
      issue:
        "Pentru curs pot seta doar o zi săptămânală și orele. Scrie ziua, fără date de calendar.",
      hasStructuredContent: !!source,
    };
  }
  if (dates.length === 2 && effectiveKind === "activity") {
    return {
      fields,
      issue: "Activitatea are o singură dată. În ce zi are loc?",
      hasStructuredContent: !!source,
    };
  }
  if (dates[0]) {
    if (
      dates.length === 1 &&
      /\b(?:sfarsit|final|pana|termin\w*)\b/.test(q) &&
      effectiveKind === "camp"
    ) fields.endDate = dates[0];
    else fields.startDate = dates[0];
    if (dates[1]) fields.endDate = dates[1];
  }
  const day = onlyDay(source, !previous?.kind);
  const allDays = [
    ...new Set(
      [
        ...q.matchAll(
          /\b(?:luni|marti|miercuri|joi|vineri|sambata|duminica)\b/g,
        ),
      ].map((m) => m[0]),
    ),
  ];
  if (allDays.length > 1) {
    return {
      fields,
      issue: "Pot pregăti un singur interval pe săptămână. Alege o zi.",
      hasStructuredContent: !!source,
    };
  }
  if (day) {
    const weekday = weekdayNumber(day);
    if (weekday >= 1 && weekday <= 7) fields.weekday = weekday;
  }
  const rangeMatch = rest.match(RANGE_TIME_RE);
  if (rangeMatch && effectiveKind === "camp") {
    return {
      fields,
      issue: "Pentru tabără scrie datele de început și sfârșit, fără ore.",
      hasStructuredContent: !!source,
    };
  }
  if (rangeMatch) {
    const startTime = normalizeClock(rangeMatch[1], rangeMatch[2]);
    const endTime = normalizeClock(rangeMatch[3], rangeMatch[4]);
    if (!startTime || !endTime || endTime <= startTime) {
      return {
        fields,
        issue: "Ora de sfârșit trebuie să fie după ora de început.",
        hasStructuredContent: !!source,
      };
    }
    fields.startTime = startTime;
    fields.endTime = endTime;
  } else if (effectiveKind !== "camp") {
    const single = rest.match(SINGLE_TIME_RE);
    if (single) {
      const clock = normalizeClock(single[1], single[2]);
      if (clock) {
        if (/\b(?:termin|pana)\b/.test(rest)) fields.endTime = clock;
        else fields.startTime = clock;
      }
    }
  }
  const seatsMatch = rest.match(
    /(?<![-\d.,])\b(\d+)\s*(?:de )?(?:locuri|participanti|persoane)\b/,
  ) ?? rest.match(/\b(?:capacitate\w*|locuri\w*)\s*(?:la|:|=|in)?\s*(\d+)\b/);
  if (seatsMatch) {
    const capacity = Number(seatsMatch[1]);
    if (
      Number.isInteger(capacity) && capacity >= 1 && capacity <= CAPACITY_MAX
    ) fields.capacity = capacity;
  }
  const amountMatch = rest.match(
    /(?<![-\d.,])\b(\d+(?:[.,]\d{1,2})?)\s*(?:de )?(?:lei|ron)\b/,
  ) ?? rest.match(
    /\b(?:pret\w*|tarif\w*)(?:\s+(?:pentru\s+)?(?:adult\w*|copii\w*))?\s*(?:la|:|=|in)?\s*(\d+(?:[.,]\d{1,2})?)(?![\d.,])/,
  );
  const hasExplicitFree = /\b(?:gratis|gratuit\w*)\b/.test(rest);
  const isAdult = /\badult\w*/.test(rest);
  if (amountMatch || hasExplicitFree) {
    const value = amountMatch ? parseScaledAmount(amountMatch[1]) : 0;
    if (value === null) {
      return {
        fields,
        issue: "Verifică suma introdusă. Scrie cel mult două zecimale, în lei.",
        hasStructuredContent: !!source,
      };
    }
    if (isAdult) {
      if (effectiveKind && effectiveKind !== "camp") {
        return {
          fields,
          issue:
            "Tariful pentru adulți, intervalul de vârstă și regulamentul sunt disponibile doar pentru tabără.",
          hasStructuredContent: !!source,
        };
      }
      fields.adultPrice = value;
    } else fields.price = value;
  }
  return {
    fields,
    hasStructuredContent: !!source,
    foundKind,
    hasExplicitFree,
    hasNumericSignal: /\d/.test(rest) || hasExplicitFree,
    explicitCoachAttempt: coachResult.attempted,
  };
}

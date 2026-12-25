import { openWords } from "../outgoing.ts";
import { corrected } from "./spelling.ts";
import { sport } from "./neutral.ts";
import { blanked, fold, inQuotes, titled } from "./text.ts";

const people =
  "copii|copiii|juniori|juniorii|adulti|adultii|participanti|participantii|fete|fetele|baieti|baietii|elevi|elevii|sportivi|sportivii|cursanti|cursantii|adolescenti|adolescentii|prescolari|scolari|tineri|seniori|incepatori|avansati|persoane";
const ages = new RegExp(
  `(\\b(?:grupa|grupe|grupei|grup|curs|cursul|cursuri|tabara|tabere|taberei|activitate|activitatea|${people}|pentru|varst[ae]\\w*)(?:\\s+(?:mica|mare|noua|medie|mici|mari|mijlocie))?((?:\\s+(?!(?:de|cu|pentru|la|in|pe|e|este|sa|intre|si)\\b)[a-z]+){0,3}?)(?:\\s+(?:de|cu|pentru)\\s+(?!la\\b)([a-z]+))?),?\\s+(?:(?:de la|de|pentru|la|e|este|sa fie|(cu varst[ae] intre|intre))\\s+)?(\\d{1,2})\\s*(-|–|—|la|si)\\s*(\\d{1,2})\\s+(?:de\\s+)?ani\\b`,
  "g",
);

const single = new RegExp(
  `(\\b(?:${people})),?\\s+(?:(?:cu\\s+varsta\\s+)?(?:(?:de|incepand)\\s+(?:la|peste|cel putin)|peste|sub|minim|pana\\s+la|de))\\s+\\d{1,2}\\s+(?:de\\s+)?ani\\b(?:\\s+in\\s+sus\\b)?`,
  "g",
);
const forPeople = new RegExp(`\\bpentru\\s+(?:${people})\\b`);
const crowd = new RegExp(`^(?:${people})$`);
const sported = new RegExp(`^(?:${sport}|${people})$`);
const alone = /^\W*(\d{1,2})\s*[-–—]\s*(\d{1,2})\s+(?:de\s+)?ani\W*$/;
const creating =
  /\b(?:cree\w*|creez|creem|adaug\w*|fa|facem|deschid\w*)\s+(?:(?:un|o)\s+)?(?:nou\w*\s+)?$/;
function cut(message: string, start: number, end: number) {
  const before = message.slice(0, start).trimEnd().replace(/\s+[sșş]i$/i, "");
  const after = message.slice(end).trimStart().replace(
    /^[sșş]i\s+/i,
    before ? ", " : "",
  ).trimStart();
  if (!before) return after.replace(/^[\s,.;!?]+/, "");
  if (!after || /^[,.;!?]/.test(after)) return before + after;
  return before + (/[,.;!?]$/.test(before) ? " " : ", ") + after;
}

export type OfferRequest = {
  message: string;
  typed: string;
  note?: string;
};

export function offerRequest(
  source: string,
  known: readonly string[] = [],
): OfferRequest {
  let message = source.normalize("NFC");
  const found: { start: number; end: number }[] = [];
  const title = titled(message);
  const text = blanked(
    message,
    !title || inQuotes(message, title) || !forPeople.test(fold(title.value)),
  );
  for (const match of text.matchAll(ages)) {
    const [whole, lead, title, word, between, low, joint, high] = match;
    const named = title.trim().split(/\s+/).filter(Boolean);
    if (
      !crowd.test(word ?? "") &&
      named.some((w) => !openWords.has(w) && !sported.test(w)) &&
      !creating.test(text.slice(0, match.index))
    ) continue;
    if (joint === "si" && !between) continue;
    if (Number(low) < 2 || Number(low) >= Number(high)) continue;
    if (
      word && word !== "varsta" && !openWords.has(word) && !sported.test(word)
    ) continue;
    const bare = /^(?:pentru|varst)/.test(lead) && !word &&
      !named.length;
    found.push({
      start: bare
        ? match.index
        : word === "varsta"
        ? match.index + lead.search(/\s+(?:de|cu)\s+varsta/)
        : match.index + lead.length,
      end: match.index + whole.length,
    });
  }
  for (const match of text.matchAll(single)) {
    const start = match.index + match[1].length;
    const end = match.index + match[0].length;
    if (!found.some((f) => start < f.end && end > f.start)) {
      found.push({ start, end });
    }
  }
  const only = alone.exec(text);
  if (only && Number(only[1]) >= 2 && Number(only[1]) < Number(only[2])) {
    found.push({ start: 0, end: message.length });
  }
  found.sort((a, b) => b.start - a.start);
  for (const { start, end } of found) message = cut(message, start, end);
  const result = corrected(message, known);
  return {
    message: result,
    typed: message,
    ...(found.length ? { note: "Vârsta se completează în formular." } : {}),
  };
}

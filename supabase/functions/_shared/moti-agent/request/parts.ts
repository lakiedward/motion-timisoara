import { sport } from "./neutral.ts";
import { isTown } from "./places.ts";
import { fold } from "./text.ts";

export type Parts = {
  name?: string;
  bare?: boolean;
  exact?: boolean;
  location?: string;
  left: string[];
};
type Span = { start: number; end: number };

const offer =
  "(?:curs(?:ul|uri|urile)?|grup(?:a|e)|tabar[a]?|tabere|activitat(?:e|ea)|antrenament(?:ul|e|ele)?)";
const venue =
  "(?:(?:noua\\s+)?(?:sala|sali|bazin(?:ul)?|teren(?:ul)?|stadion(?:ul)?|parc(?:ul)?|padurea|cabana|pensiunea|hotel(?:ul)?|baza|arena|scoala|liceul|colegiul|club(?:ul)?|complex(?:ul)?|strand(?:ul)?|lacul|casa|centrul|patinoar(?:ul)?|velodrom(?:ul)?|studio(?:ul)?))";
const mark = "\\[t\\d+\\]";
const day =
  "(?:lun(?:i|ea)|mart(?:i|ea)|miercur(?:i|ea)|jo(?:i|ia)|viner(?:i|ea)|sambat[a]?|duminic[a]?)";
const stop =
  `(?=\\s*(?:$|[,.;!?"”»)]|\\[n\\d+\\])|\\s+(?:la|in|pe|din|de\\s+la|si|cu|pentru|un|o|${day})\\b)`;
const tail =
  `(?:(?:\\s+(?:de|pentru|pe|in))?\\s+(?!(?:la|in|pe|din|si|cu|un|o|${day})\\b)(?:${mark}|[a-z]+))*?`;
const ahead = "(?:nou[a]?\\s+)?";
const named = [
  `\\b(?:numit[aei]?|intitulat[aei]?|numeste|numeasca)\\s+["„“«]?(${mark}${tail})${stop}`,
  `\\b(?:titlu(?:l)?|nume(?:le)?|denumire[a]?)(?:\\s+(?:cursului|taberei|grupei|activitatii)|\\s+nou[a]?)?\\s*(?::|\\s(?:e|este|sa\\s+fie|va\\s+fi)\\s)\\s*["„“«]?([^,.;!?"”»]*${mark}[^,.;!?"”»]*)`,
  `\\b(?:titlu(?:l)?|nume(?:le)?|denumire[a]?)(?:\\s+(?:cursului|taberei|grupei|activitatii))?\\s+(?:(?:in|cu|la)\\s+)?["„“«]?(${mark}${tail})${stop}`,
  `\\b(?:(?:ii|i|o)\\s+(?:zicem|spunem)|zi-i)\\s+["„“«]?(${mark}${tail})${stop}`,
  `\\b(?:redenum\\S*|numest\\S*)\\s+(?:[a-z]+\\s+)?(?:in|ca)\\s+["„“«]?(${mark}${tail})${stop}`,
  `\\b${offer}(?:\\s+nou[a]?)?\\s*:\\s*([^,.;!?"”»\\[]*${mark}[^,.;!?"”»\\[]*(?:${mark}[^,.;!?"”»\\[]*)*)`,
  `\\b${offer}\\s+${ahead}(?:de\\s+[a-z]+\\s+)?["„“«](${mark}[^"”»]*)["”»]`,
  `\\b${offer}\\s+${ahead}(${mark}${tail})${stop}`,
].map((source) => new RegExp(source));
const placed = new RegExp(
  `(?:(?<!\\bde\\s+)(?<![a-z])(?:la|in|pe)\\s+|\\bloc(?:atia|atie|ul)?\\s*(?::|\\s(?:e|este|sa\\s+fie)\\s)\\s*(?:la\\s+)?|(?<![a-z¤])(?<!\\b(?:din|de|la|cu|pentru|lui|spre)\\s+)(?=${venue}\\s))((?:${venue}\\s+(?:(?:de\\s+la|din)\\s+)?)?${mark}(?:\\s+${mark})*)`,
  "g",
);
const topics = [
  `\\b${offer}\\s+${ahead}(?:de|pentru|cu)\\s+(${mark})`,
].map((source) => new RegExp(source, "g"));
const plainWords = new Set(
  "zicem spunem balta rog pt organizez organizam deschid deschidem adaugam buna salut multumesc noua numeste numeasca nume cazare cazarea plecare plecarea intalnire intalnirea transport transportul"
    .split(" "),
);
const isVenue = new RegExp(`^${venue}\\b`);
export const uncertain =
  /\b(?:fara|nici|sau|ori|deloc|niciodata|decat)\b|\bn[-’']/;
const rejected =
  /\b(?:nu|cazare|cazarea|plecare|plecarea|intalnire|intalnirea|transport|transportul)\b[^,.;!?]*/g;
const aside = /^(?:cazare|plecare|intalnire|transport)/;
const person = /\b(?:cu|pentru|lui|pe)\s+$/;

const generic = new RegExp(
  `^(?:(?:${sport}|copii|copiii|juniori|adulti|incepatori|avansati|tineri|seniori|elevi|fete|baieti|mic[a]?|mici|mare|mari|medie|mijlocie|sport|sportiv[a]?|vara|iarna|de|pentru|si|cu)\\s*)+$`,
);
const dayEnd =
  "(?:luni|mar[țţt]i|miercuri|joi|vineri|s[âa]mb[ăa]t[ăa]|duminic[ăa])(?!\\p{L})";
const aboutEnd = /\s+(?:(?:și|si|şi|cu)\s+)?descriere[a]?(?!\p{L}).*$/iu;
const bareEnd = new RegExp(`(?:^|\\s+(?:de\\s+)?)${dayEnd}.*$`, "iu");
const namedEnd = new RegExp(`(?<!\\sde)\\s+${dayEnd}.*$`, "iu");
const crowdEnd =
  /\s+pentru\s+(?:copii|juniori|adul[țţt]i|elevi|tineri|[îi]ncep[ăa]tori)(?!\p{L}).*$/iu;
function placeIn(value: string) {
  const small = value === value.toLowerCase();
  for (const { index, 0: link } of value.matchAll(/\s+(?:la|[îi]n|pe)\s+/giu)) {
    const rest = value.slice(index + link.length);
    if (
      isTown(rest) || isVenue.test(fold(rest)) ||
      /^\s+la\s/i.test(link) && (small || /^\p{Lu}/u.test(rest))
    ) return { index, rest };
  }
}
const whole = (value: string, bare: boolean) =>
  value.replace(aboutEnd, "").replace(crowdEnd, "")
    .replace(bare ? bareEnd : namedEnd, "").trim();
export function cleanName(value: string, bare = false) {
  const text = whole(value, bare);
  return text.slice(0, placeIn(text)?.index).trim();
}
export function placeAfter(value: string) {
  const rest = placeIn(whole(value, false))?.rest;
  return rest && !/\d|[,.;]/.test(rest) ? rest : undefined;
}
export const cleanPlace = (value: string) =>
  /\bnr\.?$/i.test(value)
    ? ""
    : value.replace(/^\d{1,2}(?:[:.]\d{2})?\s+/, "").trim();

const marks = (text: string) => text.match(/\[T\d+\]/g) ?? [];

export function localParts(
  shown: string,
  original: (mark: string) => string,
): Parts {
  const text = shown.replace(
    /\[T\d+\]/g,
    (item) => plainWords.has(fold(original(item))) ? original(item) : item,
  );
  const restored = (value: string) =>
    value.replace(/\[T\d+\]/g, (item) => original(item));
  let plain = fold(text);
  const parts: Parts = { left: marks(text) };
  if (uncertain.test(plain)) return parts;
  const denied = new Set(
    parts.left.filter((item) => aside.test(fold(original(item)))),
  );
  plain = plain.replace(rejected, (clause) => {
    marks(clause.toUpperCase()).forEach((item) => denied.add(item));
    return "¤".repeat(clause.length);
  });
  let name: Span | undefined, bare = false;
  for (const pattern of named) {
    const match = pattern.exec(plain);
    if (!match) continue;
    const start = match.index + match[0].indexOf(match[1]);
    let value = match[1].trimEnd();
    if (/\sde$/.test(value)) {
      const own = new RegExp(`^\\s+${day}\\b`).exec(
        plain.slice(start + value.length),
      );
      if (pattern !== named.at(-1) && own) value += own[0];
      else value = value.slice(0, -3).trimEnd();
    }
    if (/\[n\d+\]/.test(value)) continue;
    if (/^\s+pentru\b/.test(plain.slice(start + value.length))) break;
    if (pattern === named.at(-1)) {
      const full = cleanName(
        restored(text.slice(start, start + value.length)),
        true,
      );
      const vague = !/\s/.test(full) && full === full.toLowerCase() &&
        /^(?:curs|antrenament|activitate|grupa)\b/.test(match[0]);
      if (!full || vague || generic.test(fold(full))) {
        marks(value.toUpperCase()).forEach((item) => denied.add(item));
        break;
      }
      if (isTown(full)) break;
      bare = true;
    }
    name = { start, end: start + value.length };
    parts.name = text.slice(name.start, name.end);
    parts.bare = bare;
    parts.exact = /:\s*["„“«]?$/.test(
      match[0].slice(0, match[0].lastIndexOf(match[1])),
    );
    break;
  }
  let places = [...plain.matchAll(placed)].map((match) => {
    const start = match.index + match[0].lastIndexOf(match[1]);
    return { start, end: start + match[1].length };
  }).filter((p) => !name || p.end <= name.start || p.start >= name.end);
  for (
    const match of plain.matchAll(new RegExp(`${mark}(?:\\s+${mark})*`, "g"))
  ) {
    const end = match.index + match[0].length;
    const inside = (p: Span) => p.start < end && p.end > match.index;
    if (
      !places.some(inside) && !(name && inside(name)) &&
      isVenue.test(
        fold(cleanPlace(restored(text.slice(match.index, end)))),
      )
    ) places.push({ start: match.index, end });
  }
  places = places.filter(({ start, end }) =>
    !/^(?:aer liber|natura|apa|mod|ritm|cadru|munte|mare$)/.test(
      fold(restored(text.slice(start, end))),
    )
  );
  if (!places.length) {
    for (const match of plain.matchAll(new RegExp(mark, "g"))) {
      const end = match.index + match[0].length;
      if (
        !(name && name.start < end && name.end > match.index) &&
        isTown(restored(text.slice(match.index, end))) &&
        !/\b(?:de|din|de\s+la|spre|dinspre)\s+$/.test(
          plain.slice(0, match.index),
        )
      ) places.push({ start: match.index, end });
    }
  }
  if (places.length === 1) {
    parts.location = text.slice(places[0].start, places[0].end);
  }
  const used = new Set([
    ...denied,
    ...marks([parts.name, parts.location].join(" ")),
  ]);
  for (const pattern of topics) {
    for (const match of plain.matchAll(pattern)) {
      used.add(match[1].toUpperCase());
    }
  }
  parts.left = parts.left.filter((item) =>
    !used.has(item) && !generic.test(fold(original(item)))
  );
  return parts;
}

export const isTitle = (value: string) =>
  /\p{Lu}/u.test(value) && !!cleanName(value, true) &&
  !generic.test(fold(value)) && !isTown(value) &&
  !isVenue.test(fold(value));

export function modelName(text: string, value: string) {
  const at = text.indexOf(value);
  if (at < 0 || !/\[T\d+\]/.test(value) || /\[N\d+\]/.test(value)) return;
  const lead = new RegExp(
    `^(?:.*\\b)?${offer}\\s+(?:nou[a]?\\s*:?\\s*)?(?=${mark})`,
  ).exec(fold(value));
  const name = lead ? value.slice(lead[0].length) : value;
  const from = text.indexOf(name);
  return person.test(fold(text.slice(0, from))) ||
      /^\s+(?:din|de|pentru|cu|in|si)\s/.test(
        fold(text.slice(from + name.length)),
      ) ||
      /^[^\[]*[,;]/.test(name)
    ? undefined
    : name;
}

export function modelPlace(text: string, value: string) {
  if (!/\[T\d+\]/.test(value) || /\[N\d+\]/.test(value)) return;
  const bare = value.replace(/^(?:la|în|in|pe)\s+/i, "");
  const at = text.indexOf(bare);
  if (at < 0) return;
  const before = fold(text.slice(0, at));
  const lead = new RegExp(`\\b${venue}\\s+$`).exec(before);
  const start = lead ? lead.index : at;
  if (/\b(?:cu|pentru|lui|de\s+la)\s+$/.test(before.slice(0, start))) return;
  return text.slice(start, at + bare.length);
}

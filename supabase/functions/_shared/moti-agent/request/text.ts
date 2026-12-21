export const fold = (text: string) =>
  text.normalize("NFC").replace(
    /[^ -~\s]/gu,
    (letter) => {
      const plain = letter.normalize("NFD").replace(/\p{M}/gu, "");
      return plain.length === letter.length ? plain : letter;
    },
  ).toLowerCase();

export type Local = { value: string; start: number; end: number };
const heading =
  /\bdescrier(?:ea|e|ii)\b(?:(?!\b(?:locati|nume|titlu|denumir|pret|ora\b|orei|locuri|avans|ziua))[^.,:;!?\d"„”“«»]){0,40}?(?:\s*:\s*(?=\S)|\s+(?:-|–|—)\s+(?=\S)|\s+textul\s+(?=\S)|\s+(?=["„“«]))/;
const titles = [
  /\b(?:numit[aei]?|intitulat[aei]?|cu numele)\s+(?=\S)/,
  /\b(?:titlu|denumire)\b(?:\s+(?:nou|noua|curs|tabara|grupa|activitate))?\s*:\s*(?=\S)/,
  /\b(?:redenum\w*|numest\w*|boteaz\w*)\b[^.,;:!?"„”“«»]*?\s(?:in|ca|drept)\s+(?=\S)/,
  /\b(?:numele|titlul|denumirea)\b[^.,;:!?"„”“«»]*?(?:\s(?:in|e|este|sa fie|va fi)\s+(?:de\s+)?(?:acum\s+)?(?!(?:prea|bun|gresit|ok|lung|scurt|corect|acelasi|bine)\w*\b)|\s*:\s*)(?=\S)/,
  /\b(?:redenum\w*|numest\w*|boteaz\w*|numele|titlul|denumirea|curs\w*|grupa|grupei|tabara|taberei|activitate\w*|antrenament\w*)\b[^.,;:!?"„”“«»]{0,30}\s(?=["„“«])/,
];
const named =
  /\b(?:numele|titlul|denumirea)\s+(?:(?:cursului|grupei|taberei|activitatii|nou|noul)\s+)*(?=\S)/;
const titleEnd =
  /[.,;!?\n]|\s+(?:si|iar|dar)\s+(?=(?:pune|punem|schimb|mut|fa\b|fac|adaug|cresc|creste|scad|mare|las|da\b|modific|seteaz|pret|ora\b|avans|locuri|\d))|\s+(?:de la|la|cu|de)\s+(?=\d)/;

function trimmed(message: string, from: number, to: number) {
  let start = from, end = to;
  while (end > start && /\s/.test(message[end - 1])) end--;
  while (start < end && /\s/.test(message[start])) start++;
  return end > start
    ? { value: message.slice(start, end), start, end }
    : undefined;
}
function quoted(message: string, start: number, nested = false) {
  if (!/["„“«]/.test(message[start])) return;
  const closing = message.slice(start + 1).search(/["”“»]/);
  if (closing < 0) return;
  let end = start + 1 + closing;
  const last = message.search(/["”“»][^"„”“«»]*$/);
  if (
    nested && last > end &&
    !/\b(?:titl|num|denum|locat|curs|grup|tabar)/.test(
      fold(message.slice(end, last)),
    )
  ) end = last;
  return trimmed(message, start + 1, end);
}

const nextLabel =
  /[.,;!?\n]\s*(?:loc|locul|locatia|locatie|zi|ziua|zile|zilele|nume|numele|titlu|titlul|denumire|denumirea|pret|pretul|ora|orele|program|programul|locuri|sport|sportul|varsta|avans|avansul|tip|tipul|data|perioada|durata)\s*:\s*\S/;
export function described(message: string): Local | undefined {
  const found = heading.exec(fold(message));
  if (!found) return;
  const start = found.index + found[0].length;
  const inner = quoted(message, start, true);
  const next = fold(message).slice(start).search(nextLabel);
  const end = next < 0 ? message.length : start + next;
  const rest = inner ? fold(message.slice(inner.end + 1)) : "";
  return inner &&
      !/^\s+(?!(?:si|iar|dar|la|cu|pune|fa|de la|pret\w*|avans\w*|locuri)\b)[a-z]/
        .test(rest)
    ? inner
    : trimmed(message, start, end);
}

export function titled(message: string): Local | undefined {
  const value = described(message);
  const text = fold(message);
  const shouting = !/\p{Ll}/u.test(message);
  const bare = shouting ? undefined : named.exec(text);
  const found =
    titles.map((pattern) => pattern.exec(text)).find((match) =>
      match &&
      (!value || match.index + match[0].length < value.start ||
        match.index > value.end)
    ) ??
      (bare && /^\p{Lu}/u.test(message.slice(bare.index + bare[0].length)) &&
          !(value && bare.index + bare[0].length >= value.start)
        ? bare
        : undefined);
  if (!found) return;
  const start = found.index + found[0].length;
  const inner = quoted(message, start);
  if (inner) return inner;
  const stop = text.slice(start).search(titleEnd);
  const limit = value && value.start > start ? value.start : message.length;
  return trimmed(
    message,
    start,
    Math.min(limit, stop < 0 ? limit : start + stop),
  );
}

export function blanked(message: string, title = true) {
  let text = fold(message);
  for (const span of [described(message), title && titled(message)]) {
    if (!span) continue;
    text = text.slice(0, span.start) + "¤".repeat(span.end - span.start) +
      text.slice(span.end);
  }
  return text;
}

export const inQuotes = (message: string, { start }: Local) =>
  /["„“«]\s*$/.test(message.slice(0, start));

export function negatedAt(message: string, at: number) {
  const clause = blanked(message, false).slice(0, at)
    .split(/[,.;!?]|\bci\b|\bdar\b|\biar\b/).at(-1)!;
  return /\b(?:nu|fara|nici)\b/.test(clause);
}

export function withoutDescription(message: string) {
  const found = described(message);
  return found
    ? message.slice(0, found.start) + message.slice(found.end)
    : message;
}

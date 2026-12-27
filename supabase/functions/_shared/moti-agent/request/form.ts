import { openWords } from "../outgoing.ts";
import { blanked, described, fold, inQuotes, titled } from "./text.ts";
import {
  bare,
  blank,
  joint,
  sport,
  unit,
  withoutAddress,
  withoutNeutral,
  withoutTitleNumber,
} from "./neutral.ts";
import { mentionsAnyDay } from "./weekday.ts";

const place =
  "(?:sal(?:a|i|ii)|teren(?:ul)?|bazin(?:ul)?|hala|arena|baza|corp(?:ul)?|etaj(?:ul)?|gimnazi(?:ul)?|scoala|liceul?|colegiul?|gradinita|stadion(?:ul)?|parcul?|strand(?:ul)?|club(?:ul)?|cabana|hotel(?:ul)?|sector(?:ul)?|cladirea|poarta|culoar(?:ul)?|pista|patinoar(?:ul)?|complex(?:ul)?)";
const named = [
  `\\b${place}\\s+(?:(?:generala|gimnaziala|sportiva)\\s+)?(?:(?:nr|numarul)\\.?\\s*)?\\d{1,3}${bare}`,
  `\\b${place}\\s+(?:${joint}[a-z]+\\s+){1,3}(?:[1-6]|(?:nr|numarul)\\.?\\s*\\d{1,3})${bare}`,
  `\\b${sport}\\s+[1-6]${bare}`,
  "\\b[a-eu]\\d{1,2}\\b",
  "\\b(?:cele|cei|ambele)\\s+(?:doua|doi|trei|patru|[2-9])\\s+(?:curs|sedint|antrenament|grup|taber|activitat)\\w*",
].map((source) => new RegExp(source, "g"));
const copied =
  /\b(?:ca|copiaz\w*|copiez|refa|reia|repet\w*|folos\w*|model\w*|la fel)\b.*\b20[12]\d\b(?!\s*(?:de\s+)?(?:lei|ron|locuri))/;

const words =
  /\b(?:doua|trei|patru|cin|cinci|sai|sase|sapte|opt|noua)(?:j|zeci|sute)[a-z]*\b|\b(?:zero|unu|doi|trei|patru|cinci|sase|sapte|opt|zece|[a-z]+sprezece|[a-z]{3,}zeci|suta|sute|duzin[aei]|duzini|(?:uns|dois|douas|treis|pais|cincis|cins|sais|saptes|saptis|opts|optis|nouas)pe)\b|\bo\s+mie\b|\b(?:doua|trei)\s+mii\b|(?<!\ba\s)\bdoua\b|\b(?:la|ora|orele|spre|dupa)\s+una\b|\b(?:la|ora|orele|spre|dupa)\s+noua(?=\s*(?:$|[,.;!?]|(?:fix|seara|dimineata|si|jumate|jumatate|incep\w*|termin\w*)\b))|\bnoua\s+(?:lei|locuri|participanti)\b|\b(?:numarul|numar|nr)\b\.?\s*(?:un|una|noua)\b|¤\s*,\s*noua(?=\s*(?:$|[,.;!?]))/g;

const noun =
  "(?:pret\\w*|tarif\\w*|avans\\w*|locuri\\w*|capacitat\\w*|ora|ore|orei|orele|orar\\w*|programul|durata)";
const nouns =
  `${noun}(?:\\s*(?:,|\\bsi\\b|\\bsau\\b|\\bnici\\b)\\s*(?:nici\\s+)?${noun})*`;
const end = "(?=\\s*(?:$|[,.;!?]|(?:si|iar|dar|doar|numai|ci)\\b))";
const same =
  "(?:ok|okay|bine|bun\\w*|la fel|asa|neschimbat\\w*|corect\\w*|perfect\\w*|acela\\w*|aceeasi|cum\\s+(?:e|este|sunt|era\\w*))";
const kept = [
  `\\b(?:las\\w*|pastr\\w*|mentin\\w*)\\s+(?:acelasi\\s+|aceeasi\\s+|tot\\s+)?${nouns}(?:\\s+${same})*${end}`,
  `\\b(?:nu(?:\\s+mai)?|fara\\s+sa)\\s+(?:schimb\\w*|modific\\w*|ating\\w*|umbl\\w*\\s+la)\\s+${nouns}${end}`,
  `\\b${nouns}\\s+(?:e|este|sunt|raman\\w*|sa ramana)\\s+${same}${end}`,
  `\\b(?:la\\s+)?(?:acelasi|aceeasi|aceleasi)\\s+${noun}${end}`,
].map((source) => new RegExp(source, "g"));

const money =
  /\b(?:pret(?:ul|ului|uri|urile|urilor|u)?|tarif\w*|cost(?:a|e|ul|uri|urile)?|tax[ae]|avans(?:ul|ului|uri|u)?|acont\w*|arvun\w*|lei|leu|leul|ron|roni|euro?|bani|banii|gratis|gratuit\w*|scump\w*|ieftin\w*|reducer\w*|discount\w*|promoti\w*|procent\w*|plata|plati|platesc|plateste|platim|platiti|plateasca|achit[ae]?|achitam|achite|achitati|cash|numerar|degeaba|moca|pomana|scuti\w*|scutesc)\b|\bnu\s+(?:mai\s+)?(?:(?:cer|cerem|iau|luam|percep\w*|incas\w*)\b|(?:ia|da|dea|ceara|cere)\s+nimic\b)|\b(?:intrare[a]?|acces(?:ul)?|participare[a]?)\s+(?:e\s+|este\s+|sa fie\s+)?liber[a]?\b|[%€$]/;
const seats =
  /\b(?:locuri\w*|capacit\w*|plafon\w*|incap\w*|nelimitat\w*)\b|\bmai\s+(?:e|este|am|avem|fa|faceti)\s+loc\b|\b(?:numar\w*|maxim\w*|minim\w*|limit\w*|mai\s+(?:mult|putin)\w*)\s+(?:de\s+)?(?:copii|participant\w*|persoane|cursanti|sportivi|elevi|inscrisi|oameni|juniori|adulti)\b/;
const hours =
  /\b(?:or[ae]|orei|orele|orar\w*|durat\w*|dureaz\w*|dureze|minute?|min|jumatate|jumate|sfert|devreme|tarziu|dimineat\w*|dimineti\w*|seara|serii|seri|serile|pranz\w*|amiaz\w*|noapte\w*|prelung\w*|termin[ae]|terminam|terminarea|incheie|finalul|ajusteaz\w*)\b|\bdupa[- ]?(?:mas|amiaz)\w*|\bsfars(?:it\w*|e\w*)\b(?!\s+de\s+sapt)/;
const amounts =
  /\b(?:dubl\w*|tripl\w*|injumatat\w*|cresc\w*|crest\w*|mar(?:esc|este|im|iti|easca)|major\w*|scad\w*|micsor\w*|redu\w*|ridic[ai]?|ridicam|cobor\w*|coboar\w*|urc[ai]?|urcam|diminu\w*)\b|\bmai\s+(?:mult\w?|putin\w?|mic\w*|mar[ei]|sus|jos)\b/;
const shift = /\b(?:decal\w*|devans\w*|aman[ai]?|amanam|reprogram\w*)\b/;
const timetable =
  /\b(?:schimb\w*|modific\w*|ajust\w*)\s+(?:\w+\s+)?program(?:ul|ului)?\b/;
const stretch =
  /\b(?:scurteaz\w*|extind\w*|lungest\w*)\b[^,.;]*\b(?:sedint|lecti|curs|antrenament|program|tabar|taber|activitat)|\b(?:sedint|lecti|curs|antrenament|program)\w*\s+(?:sa fie\s+)?mai\s+(?:scurt|lung)/;
const texts =
  /\b(?:descri\w*|titlu\w*|text\w*|nume\w*|detali\w*|informat\w*|poz[ae]\w*|fotograf\w*|imagin\w*|fisier\w*|regulament\w*|copert\w*|document\w*)\b/;

const reading =
  /^\W*(?:(?:si|sau|iar|dar|buna|salut|te rog|moti|deci|ok)[\s,!]+)*(?:(?:de |pana )?la ce or|cand\b|ce\b|care\b|cine\b|cum (?:stau|arata|e|este|se|sunt|vad|vedem|aflu|aflam|gasesc|verific|citesc)\b|cat\w?\b|arata|zi-?\s?mi|spune-?\s?mi|unde\b|cu ce\b|citeste|verifica|vad\b)/;
const closed =
  /^\W*(?:(?:si|dar|buna|salut|te rog|moti|deci)[\s,!]+)*(?:e|este|sunt|mai|are|am|avem|au|se|exista|trebuie|include|costa|s-a\w*|s-au)\b/;
const stated =
  /\b(?:e|este|sunt|are|au|se|exista|trebuie|includ\w*|costa|incep\w*|tin\w*|dureaz\w*|intra|raman\w*)\b/;
const lesson =
  /\b(?:program\w*|orar\w*|antrenament\w*|sedint\w*|curs\w*|activitat\w*|am|avem|incep\w*|termin\w*|liber\w*|ocupat\w*|urmeaz\w*)\b/;
const changing =
  /\b(?:daca|mut\w*|pun|pune|punem|puna|pui|puneti|schimb\w*|modific\w*|fa|fac|faci|facem|faceti|adaug\w*|vreau|vrem|vrea|hai|cree\w*|creez|incepem|sa\s+\w+|ar fi|zic\w*|lasa|lasam|anul\w*|sterge\w*|scoat\w*|scot|renunt\w*|set\w*|cer|cerem|ceri|fara|doar|numai|prefer\w*|propun\w*)\b/;
const more =
  /(?<!\b(?:cel|cea|cele|cei)\s+)\bmai\s+(?:mult\w?|putin\w?|mic\w*|mar[ei]|sus|jos|ieftin\w*|scump\w*|devreme|tarziu|lung\w*|scurt\w*)\b|\b(?:jumatate|jumate|sfert|treime|dublu|triplu)\b/;
const subject =
  /\b(?:cursul|antrenamentul|sedinta|grupa|activitatea|tabara|programul|orarul|incep\w*|termin\w*|e|este|fie|va|vine|tine|dureaza)\b(?!\s+(?:meu|mea|nostru))[^?]*\d/;
const request =
  /\b(?:(?:as\s+|am\s+)?(?:vreau|vrea|vrem)\s+sa\s+(?:vad|stiu|aflu)|(?:pot|poti|putem|puteti)\s+(?:sa\s+)?(?:vad|vedea|afla|aflu|(?:imi|sa-mi)\s+(?:arat\w*|spu\w*|zic\w*))|(?:imi|sa-mi)\s+(?:arati|spui|zici))\b/;

const numeric = (text: string) =>
  /\p{N}/u.test(text) || text.search(words) >= 0;
function asks(source: string) {
  const text = source.replace(request, "arata");
  const open = /\?\s*$/.test(text);
  if (
    changing.test(text) || more.test(text) || shift.test(text) ||
    stretch.test(text) || amounts.test(
      text.replace(/\bcel\w*\s+mai\s+\w+|\breducer\w*/g, ""),
    )
  ) return false;
  if (numeric(text)) {
    return (open || reading.test(text)) && lesson.test(text) &&
      /^\W*(?:si\s+)?(?:ce|am|avem)\b|\b(?:am|avem)\b/.test(text) &&
      !subject.test(text.replace(/^\W*ce\s+(?:e|este)\b/, "")) &&
      !money.test(text) && !seats.test(text) &&
      !/\d{3}|\d\s*[-–—/]\s*\d|[^\d\s:]\d/.test(text);
  }
  return reading.test(text) ||
    open && (closed.test(text) || stated.test(text)) ||
    /^\W*programul\s+(?:meu|de|pe|din)\b/.test(text) ||
    /^\W*(?:am|avem)\b/.test(text) && lesson.test(text) &&
      !money.test(text) && !seats.test(text);
}
const alongside = new RegExp(
  `^\\W*(?:(?:si|sau)\\s+)?(?:la\\s+)?(?:(?:${noun}|dimineata|seara|dupa-?\\s?(?:masa|amiaza)|reducerile)(?:\\s+(?:cursului|taberei|grupei))?)\\W*$`,
);
function withoutQuestions(text: string) {
  let asked = false;
  return text.split(/(?<=[,.;!?\n])(?!\d)|(?=\b(?:si|iar|dar|apoi)\s)/).map(
    (clause) => {
      asked = asks(clause) || asked && alongside.test(clause) &&
          !numeric(clause);
      return asked ? "¤".repeat(clause.length) : clause;
    },
  ).join("");
}

function properNames(message: string, text: string) {
  if (!/\p{Ll}/u.test(message)) return text;
  const source = message.normalize("NFC");
  for (
    const match of source.matchAll(
      /(?<=[\p{L}\d,;:)]\s+)\p{Lu}[\p{L}\p{M}]+(?:\s+(?:[1-6](?![\p{L}\d])|\p{Lu}[\p{L}\p{M}]+))*/gu,
    )
  ) {
    const found = fold(match[0]), word = /^[a-z]+/.exec(found)?.[0] ?? "";
    const after = fold(source.slice(match.index + match[0].length));
    const compound = /\s/.test(found);
    if (
      word !== "costa" &&
        (!compound || openWords.has(word) && !spelled.test(found)) ||
      new RegExp(`^\\s*(?:${unit})`).test(after)
    ) continue;
    text = text.slice(0, match.index) + "¤".repeat(match[0].length) +
      text.slice(match.index + match[0].length);
  }
  return text;
}
const spelled =
  /^(?:doi|doua|trei|patru|cinci|sase|sapte|opt|noua|zece)\s+[a-z]/;

const sold =
  /\d\s*(?:(?:de\s+)?(?:lei|leu|ron|euro?|locuri|participanti|la suta|procente?)\b|%|€|:\d\d)|\b(?:ora|orele|de la|la)\s+\d/;
const ordered =
  /(?:^|[.!?\n,;]\s*|\bsi\s+)(?:pune|fa|schimba|modifica|muta|seteaza|creste|scade|adauga|mareste)\b[^.!?\n]*(?:\d\s*(?:de\s+)?(?:lei|ron|locuri|%)|\b(?:pret|avans|ora\s+\d)|\bla\s+\d{1,2}(?::\d\d)?\s*(?:$|[.,;!?\n]))|[.!?\n,;]\s*(?:si\s+)?(?:pret\w*|tarif\w*|avans\w*|locuri\w*)\s*(?:e|este|la|devine|sa fie|:)?\s*\d/;

export function soldTitle(message: string) {
  const title = titled(message);
  return !!title && !inQuotes(message, title) && sold.test(fold(title.value));
}
export function soldText(message: string) {
  const text = described(message);
  return !!text && !inQuotes(message, text) && ordered.test(fold(text.value));
}
const numbersInside = (message: string) =>
  soldTitle(message) || soldText(message);

export const orders = (message: string) =>
  /^\W*(?:(?:te rog|va rog|si|dar|apoi|vreau sa|as vrea sa)\s+)*(?:pune|punem|pun|fa|facem|schimb\w*|modific\w*|mut[aă]?|mutam|set\w*|cresc\w*|crest\w*|mar\w*|scad\w*|reduc\w*|adaug\w*|vreau|cree\w*|las\w*|micsor\w*|ieftin\w*|scump\w*|dubl\w*)\b/
    .test(fold(message));

function offerText(message: string) {
  let text = blanked(message);
  text = withoutTitleNumber(message, withoutAddress(text));
  text = withoutNeutral(text);
  for (const pattern of named) text = blank(text, pattern);
  text = properNames(message, text);
  if (copied.test(text)) text = blank(text, /\b20[12]\d\b/g);
  for (const pattern of kept) text = blank(text, pattern);
  return text;
}

export function asksOffer(message: string): boolean {
  const text = offerText(message);
  return (money.test(text) || seats.test(text)) &&
    !/[a-z\d]/.test(
      withoutQuestions(text).replace(
        /\b(?:buna|salut|te rog|va rog|moti|multumesc)\b/g,
        "",
      ),
    );
}
export const offerReply =
  "Nu văd de aici valorile ofertei. Prețul, numărul de locuri și avansul taberei sunt în formular: deschide „Cursuri”, „Activități” sau „Tabere” și apasă „Editează” pe ofertă.";

export function formOnly(message: string): boolean {
  if (numbersInside(message)) return true;
  const text = withoutQuestions(offerText(message));
  if (/\p{N}/u.test(text) || text.search(words) >= 0) return true;
  if (money.test(text) || seats.test(text) || hours.test(text)) return true;
  if (texts.test(fold(message))) return false;
  return amounts.test(text) || stretch.test(text) ||
    (shift.test(text) || timetable.test(text)) && !mentionsAnyDay(text);
}

function mixed(message: string) {
  const text = fold(message);
  return !!described(message) || !!titled(message) ||
    /\b(?:titlu\w*|nume\w*|denumir\w*|redenum\w*|descri\w*|locati\w*|sala|bazin\w*|teren\w*)\b/
      .test(text) ||
    mentionsAnyDay(text.replace(/\b(?:de|din)\s+[a-z]+/g, ""));
}

const numbers = new Set([
  "time",
  "capacity",
  "price",
  "percent",
  "form",
  "schedule",
  "startTime",
  "endTime",
  "pricePerSession",
  "depositMode",
  "depositValue",
]);
const record = (v: unknown): v is Record<string, unknown> =>
  !!v && typeof v === "object" && !Array.isArray(v);
export function asksNumber(answer: unknown): boolean {
  if (!record(answer)) return false;
  return answer.kind === "clarify" && numbers.has(String(answer.field)) ||
    answer.kind === "patch" && record(answer.changes) &&
      Object.keys(answer.changes).some((key) => numbers.has(key));
}

export function formAnswer<T>(message: string, draft?: T) {
  return {
    form: true as const,
    needsInput: true as const,
    reply: [
      "Prețul, locurile, avansul și orele se schimbă doar în formularul ofertei.",
      ...(mixed(message)
        ? [
          "Nu am aplicat nimic din mesaj. Scrie separat partea fără numere.",
        ]
        : []),
      ...(draft ? ["Ce ai completat rămâne neschimbat."] : []),
    ].join(" "),
    ...(draft ? { draft: structuredClone(draft) } : {}),
  };
}

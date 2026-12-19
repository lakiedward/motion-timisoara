import {
  addresses,
  calendar,
  numbersInWords,
  offerAfter,
  offerBefore,
} from "./request/neutral.ts";
import { described, titled } from "./request/text.ts";

const fold = (text: string) =>
  text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();

export const openWords: ReadonlySet<string> = new Set(
  `a ai al ale am ar are as au ati avem aveti avea aveam vrem vreau vrei vreti
  vor voi sa se si s m n i l o ii il le mi ma te ti ne va isi imi iti lui ei
  este e sunt era fie fi in din la de pe cu pana dupa inainte peste sub intre
  pentru prin spre catre decat ca cand cum unde ce care cine cat cate cati cata
  sau ori dar iar insa deci atunci acum apoi totusi daca nu fara nici deloc
  niciodata mai doar numai exclusiv tot toata toate toti intreg intreaga
  aceeasi acelasi aceasta acest asta astea acesta asa altceva alta alt
  un una unu unei unui doi doua trei patru cinci sase sapte opt noua zece
  unsprezece doisprezece douasprezece treisprezece paisprezece cincisprezece
  saisprezece saptesprezece optsprezece nouasprezece douazeci treizeci patruzeci
  cincizeci saizeci saptezeci optzeci nouazeci suta sute mie mii zeci duzina
  duzini duzinii pereche perechi jumatate jumate sfert dublu prima primul al
  luni marti miercuri joi vineri sambata duminica azi astazi maine ieri
  saptamana saptamanal saptamanii saptamani fiecare zi ziua zile zilnic lunar
  dimineata seara pranz pranzul amiaza noaptea ora ore orei orele minute min
  curs cursul cursului cursuri cursurile tabara tabere tabara tabara taberei
  taberele taberelor activitate activitatea activitatii activitati
  activitatile sedinta sedinte sedintei sedintele antrenament antrenamentul
  antrenamente antrenamentele grupa grupei grupe grup oferta oferte ofertei
  concurs concursul concursului concursuri concursurile traseu traseul
  traseului trasee traseele categorie categoria categoriei categorii
  categoriile program programul programului orar orarul propunere propunerea
  propunerii nume numele numelui titlu titlul denumire denumirea descriere
  descrierea loc locul locuri locurile capacitate capacitatea plafon incapa incape scump scumpa scumpe ieftin ieftina ieftine gresit gresita corect total plafonul
  participanti maxim minim pret pretul pretului tarif tariful avans avansul
  avansului rest restul lei leu ron bani euro eur procent procente procentul
  inceput inceputul inceapa incepe incepem start startul sfarsit sfarsitul
  final finalul durata interval intervalul locatie locatia locatiei sala sali
  salii bazin bazinul teren terenul adresa galerie galeria galeriei poza
  pozele poze regulament regulamentul regulamentului fisier fisierul
  muta mutam mut mutati mute deplaseaza decaleaza schimba schimb schimbam
  schimbati schimbe modifica modific modificam modificati modifice pune pun
  punem puneti puna fa fac facem faceti faca creeaza creez crea adauga adaug
  adaugam sterge sterg stergem stearsa redenumeste numeste rectific corectez
  corecteaza actualizeaza seteaza creste scade reduce mareste micsoreaza
  pastreaza pastram pastrez lasa las lasam ramane ramanem raman anuleaza anulez
  anula anulam anulati renunt renunta renuntam salva salvez salveaza salvezi
  razgandit confirm confirma confirmi atasez ataseaza ascunde ascund arata
  arati dezactiveaza activeaza opreste opri reia publica aleg alege alegem
  ales prefera prefer zice zic coste costa incap incapem mergem merge prinde
  stau sta vad vezi spune ajunge trebuie vine vin poti pot putem putea imi
  anul an trecut trecuta vechi veche nou noi bine exact exacta fix fapt cam
  aproximativ circa probabil poate putin putine putini scurteaza mult multe multi identic
  fel acolo aici da ok vrea preferinta preferintele preferata preferat uita
  scrie genereaza propune totul totu devreme tarziu gratis gratuit text textul numit numita intitulat intitulata gratuita munte
  ianuarie februarie martie aprilie iunie iulie august septembrie octombrie
  noiembrie decembrie lunea martea miercurea joia vinerea sambetele duminicile
  pretu cursu avansu locu
  incep inca inscriere inscrieri inscrierile inscrierea termen termenul
  reducere reducerea copiaza copiez vara iarna toamna primavara luna prea ceva
  tine mic mica mici plata plati cash numerar inot tenis fotbal baschet volei
  handbal karate judo dans yoga pilates ciclism alergare atletism gimnastica
  triatlon drumetie schi patinaj escalada sah
  vreo jur lipseste aiba coboara coboram urca ridica hai ci inchide deschide
  tineti dureaza maresc marim reduc reducem cobor urc ridic
  copii adulti incepatori avansati juniori seniori atractiva atractiv scurta
  scurt lunga simpla detaliata persoana
  repetat recurent cel cea cei cele ultima ultimul`
    .split(/\s+/).filter(Boolean),
);
const inflected =
  /^(?:(?:curs|pret|tarif|avans|participant|loc|program|antrenament|minut|numar)(?:ul|ului|uri|urile|urilor|i|ii|ilor|e|ele|elor)|(?:sedint|activitat|capacitat|grup|taber)(?:a|e|ei|ele|elor|i|ii|ile|ilor)|numar|numere)$/;
const units = new Set(["RON", "EUR"]);
const weekdays = new Set(["luni", "marti", "miercuri", "joi", "vineri"]);
const guarded: Record<
  string,
  { before?: RegExp; after?: RegExp; never?: RegExp }
> = {
  max: { after: /^\.?\s+(?:de\s+)?\d/ },
  maxim: { after: /^\s+(?:de\s+)?\d/ },
  pana: {
    never: /\bla\s+$/,
    after:
      /^\s+(?:(?:la|in|pe)\s+)?(?:(?:ora|orele|data de|sfarsitul|finalul|ultima|urmatoarea)\b|luni|marti|miercuri|joi|vineri|sambata|duminica|ianuarie|februarie|martie|aprilie|iunie|iulie|august|septembrie|octombrie|noiembrie|decembrie|\d)/,
  },
  costa: { after: /^\s+\d/ },
  august: { before: /(?:\d|\bin|\bluna|\bdin)\s+$/ },
  vara: { before: /\b(?:la|in|de|dar|asta)\s+$/ },
  luna: {
    after:
      /^\s+(?:viitoare|trecuta|asta|aceasta|urmatoare|ianuarie|februarie|martie|aprilie|mai|iunie|iulie|august|septembrie|octombrie|noiembrie|decembrie)\b/,
    before:
      /(?:\b(?:lei|ron)|(?:\d|\b(?:lei|ron|ori|sedinte|antrenamente|pret\w*|tarif\w*|avans\w*|plata|plati))\s+pe)\s+$/,
  },
  mare: { before: /\b(?:prea|mai|la)\s+$/ },
  mari: { before: /\b(?:prea|mai)\s+$/ },
  mica: { before: /\bmai\s+$/ },
};
const numeral =
  "(?:\\d+|zero|un[ua]|do[iu][aă]?|trei|patru|cinci|[sșş]ase|[sșş]apte|opt|nou[aă]|zece|\\p{L}+sprezece|\\p{L}+zeci)";
const numericRun = new RegExp(
  `(?<![\\p{L}\\p{M}\\d])${numeral}(?:(?:[^\\p{L}\\d%€$]+(?:[sșş]i[^\\p{L}\\d]+)?)${numeral}){2,}(?![\\p{L}\\p{M}\\d])`,
  "giu",
);
const punctuation = /^[\s.,:;?!%()'"’„”“€$+\-–—→=>/…]$/u;
const amount = /^\s*(?:de\s+)?(?:lei|leu|ron|eur|euro|bani|locuri)\b/i;
type Span = { start: number; end: number; hidden: boolean };

export type Outgoing = {
  text: string;
  marks: readonly { text: string; start: number }[];
  restore: (value: unknown) => unknown;
};

function readable(word: string, at: number, text: string, shouting: boolean) {
  if (/^\d+$/.test(word)) {
    if (word.length > 5 || word.length > 2 && word.startsWith("0")) {
      return false;
    }
    return !/^(?:19|20)\d\d$/.test(word) ||
      amount.test(text.slice(at + word.length));
  }
  const plain = fold(word);
  if (people.test(plain) && /\d\s+(?:de\s+)?$/i.test(text.slice(0, at))) {
    return /^\p{Ll}/u.test(word) || shouting;
  }
  const rule = Object.hasOwn(guarded, plain) ? guarded[plain] : undefined;
  if (!rule && !openWords.has(plain) && !inflected.test(plain)) return false;
  const accented = /^(?:costă|până|lună)$/u.test(word.normalize("NFC"));
  if (
    rule && !accented &&
      !(rule.after?.test(fold(text.slice(at + word.length))) ||
        rule.before?.test(fold(text.slice(0, at)))) ||
    rule?.never?.test(fold(text.slice(0, at)))
  ) return false;
  return shown(word, plain, at, text, shouting);
}
const countedOffer =
  /^\s+(?:nou\s+)?(?:curs|antrenament|program|grup|concurs|atelier|club|loc)\b/;
const people = /^(?:persoane|cursanti|sportivi|inscrisi)$/;
function shown(
  word: string,
  plain: string,
  at: number,
  text: string,
  shouting: boolean,
) {
  const opening = /(?:^|[.!?\n])\s*$/.test(text.slice(0, at));
  return opening || shouting || units.has(word) ||
    weekdays.has(plain) || !/^\p{Lu}/u.test(word);
}

const numberWord =
  "(?:\\d+|zero|una?|unu|doi|doua|trei|patru|cinci|sase|sapte|opt|noua|zece|[a-z]+sprezece|[a-z]{3,}zeci|suta|sute|mie|mii|o|si|de|din|intre|pana|la|pe|ianuarie|februarie|martie|aprilie|mai|iunie|iulie|august|septembrie|octombrie|noiembrie|decembrie|prima|intai)";
const onlyNumber = new RegExp(
  `^[\\s\\p{P}\\p{S}]*${numberWord}(?:[\\s\\p{P}\\p{S}]*${numberWord})*[\\s\\p{P}\\p{S}]*$`,
  "u",
);
const sold =
  /^\d+(?:[.,]\d+)?\s*(?:(?:de\s+)?(?:lei|leu|ron|bani|euro?|locuri|loc|participanti|persoane|copii|sedinte|ore|min\w*|h)(?![a-z])|%|€|:\d\d|[-–—]\s*\d)/;

export function outgoing(
  text: string,
  numbers = false,
  tagged = false,
): Outgoing {
  const shouting = !/\p{Ll}/u.test(text);
  const spans: Span[] = [
    ...text.matchAll(/[\p{L}\p{M}\d]+|[^\p{L}\p{M}\d]/gu),
  ].map((match) => {
    const word = match[0], start = match.index;
    return {
      start,
      end: start + word.length,
      hidden: /^[\p{L}\p{M}\d]/u.test(word)
        ? !readable(word, start, text, shouting)
        : !punctuation.test(word),
    };
  });
  const timeless = text.replace(
    /(?<!\d)(?:[01]?\d|2[0-3]):[0-5]\d(?!\d|\s*[:.]\s*\d)/g,
    (time) => "%".repeat(time.length),
  );
  for (
    const pattern of [
      numericRun,
      /(?<![\p{L}\p{M}\d])\p{L}(?:[\s.,-]+\p{L}(?![\p{L}\p{M}\d])){2,}/gu,
    ]
  ) {
    for (const match of timeless.matchAll(pattern)) {
      const end = match.index + match[0].length;
      for (const span of spans) {
        if (span.start >= match.index && span.end <= end) span.hidden = true;
      }
    }
  }
  for (const chunk of text.matchAll(/[^\s,;:!?()"„”“/]+/gu)) {
    const end = chunk.index + chunk[0].length;
    const glued = spans.filter((s) => s.start >= chunk.index && s.end <= end);
    if (glued.some((s) => s.hidden)) {
      const stop = /[.…]+$/.exec(chunk[0])?.[0].length ?? 0;
      for (const span of glued) {
        if (span.end <= end - stop) span.hidden = true;
      }
    }
  }
  for (const match of fold(text).matchAll(/\bdupa[- ]?(?:masa|amiaz\w*)\b/g)) {
    for (const span of spans) {
      if (
        span.start >= match.index &&
        span.end <= match.index + match[0].length
      ) span.hidden = false;
    }
  }
  const locals = [described(text), titled(text)];
  for (const value of locals) {
    if (!value) continue;
    for (const span of spans) {
      if (span.start >= value.start && span.end <= value.end) {
        span.hidden = true;
      }
    }
  }
  const places = numbers ? [] : addresses(text);
  const within = (a: { start: number; end: number }) =>
    [...places, ...locals].some((b) => b && a.start < b.end && a.end > b.start);
  const dates = numbers ? [] : calendar(text).filter((d) => !within(d));
  const concealed = numbers
    ? []
    : [...places, ...dates, ...numbersInWords(text)];
  for (const span of spans) {
    if (
      !numbers && /^\d/.test(text.slice(span.start)) ||
      concealed.some((p) => span.start >= p.start && span.end <= p.end)
    ) span.hidden = true;
  }
  if (!numbers) {
    const plain = fold(text);
    const apart = plain.length === text.length;
    let beside = -1;
    for (const span of apart ? spans : []) {
      const word = plain.slice(span.start, span.end);
      const gap = beside < 0 ? "-" : plain.slice(beside, span.start);
      const rest = plain.slice(span.end);
      const closing =
        /^\s*(?:$|[.,;:!?)]|(?:e|este|de|din|la|pe|in|cu|si|luni|marti|miercuri|joi|vineri|sambata|duminica)\b)/
          .test(rest);
      const near = /^[\s,]+(?:[a-z]+[\s,]+){0,3}$/.test(gap);
      const before = plain.slice(0, span.start);
      const loose = places.length > 0 && /^(?:una?|noua)$/.test(word) &&
        !countedOffer.test(rest) && !offerAfter(rest) && !offerBefore(before);
      if (
        loose ||
        word === "una" && near && !/^\s+(?:din|dintre|care)\b/.test(rest) ||
        word === "un" && near && closing ||
        word === "noua" && near && !offerBefore(gap) && !offerAfter(rest)
      ) span.hidden = true;
      if (span.hidden && /[a-z\d]/.test(word) && !/^una?$/.test(word)) {
        beside = span.end;
      }
    }
  }
  const join =
    /^\s+(?:de|din|al|a|ai|ale|cel|cea|la|cu|pe|sub|si|lui)(?:\s+(?:al|a|cel|cea|la))?\s+$/;
  const hidden = spans.filter((s) => s.hidden);
  for (let i = 1; i < hidden.length; i++) {
    const from = hidden[i - 1], to = hidden[i];
    const gap = fold(text.slice(from.end, to.start));
    const capital = (at: number) => /^\p{Lu}/u.test(text.slice(at));
    if (
      dates.some((d) => to.start === d.start || from.end === d.end) ||
      !/\p{L}/u.test(text.slice(from.start, from.end)) ||
      !/\p{L}/u.test(text.slice(to.start, to.end)) || !join.test(gap) ||
      !(/^\s+(?:de|din|al|a|ai|ale)\s/.test(gap) ||
        !shouting && capital(from.start) && capital(to.start) &&
          /^\s+(?:cel|cea|sub|lui)\s/.test(gap))
    ) continue;
    for (const span of spans) {
      if (span.start >= from.end && span.end <= to.start) span.hidden = true;
    }
  }
  const parted = (from: number, to: number) =>
    to > from &&
    ([...locals, ...dates].some((v) =>
      v && (to === v.start || from === v.end)
    ) ||
      !shouting && /\p{Ll}/u.test(text.slice(from - 1, from)) &&
        /^\p{Lu}\p{Ll}/u.test(text.slice(to)) &&
        /(?<![\p{L}\p{M}\d])\p{Ll}[\p{L}\p{M}]*$/u.test(text.slice(0, from)) &&
        !locals.some((v) => v && from > v.start && to < v.end));
  const marks: { text: string; start: number }[] = [];
  let result = "";
  for (let i = 0; i < spans.length; i++) {
    const { start, end, hidden } = spans[i];
    if (!hidden) {
      result += text.slice(start, end);
      continue;
    }
    let last = i;
    for (let j = i + 1; j < spans.length; j++) {
      if (spans[j].hidden) {
        if (
          parted(spans[last].end, spans[j].start) ||
          tagged && sold.test(fold(text.slice(spans[j].start))) &&
            /\s$/.test(text.slice(0, spans[j].start)) &&
            ![...places, ...locals].some((v) =>
              v && spans[j].start >= v.start && spans[j].end <= v.end
            )
        ) break;
        last = j;
      } else if (!/^[ \t-]$/.test(text.slice(spans[j].start, spans[j].end))) {
        break;
      }
    }
    marks.push({ text: text.slice(start, spans[last].end), start });
    const covered = fold(text.slice(start, spans[last].end));
    const tag = tagged &&
        (onlyNumber.test(covered) || /^\d+\s+(?:de\s+)?nopti$/.test(covered))
      ? "N"
      : "T";
    result += `[${tag}${marks.length}]`;
    i = last;
  }
  const restore = (value: unknown): unknown => {
    if (typeof value === "string") {
      return value.replace(/\[[TN](\d+)\]/g, (_, index) => {
        const original = marks[Number(index) - 1]?.text;
        if (original === undefined) throw Error("PLACEHOLDER");
        return original;
      });
    }
    if (Array.isArray(value)) return value.map(restore);
    if (value && typeof value === "object") {
      return Object.fromEntries(
        Object.entries(value).map(([key, item]) => [key, restore(item)]),
      );
    }
    return value;
  };
  return { text: result, marks, restore };
}

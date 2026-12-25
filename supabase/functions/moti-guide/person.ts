import { MOTI_GUIDES } from "../_shared/moti/catalog.ts";
import { looksSensitive } from "../_shared/moti/privacy.ts";

const PRODUCT_WORDS = [
  "motion", "moti", "romania", "google", "apple", "android", "ios", "iphone",
  "stripe", "qr", "pdf", "gpx", "excel", "whatsapp", "facebook", "instagram",
  "gmail", "chrome", "safari", "ok", "okay",
];

const COMMON_WORDS = `
cum unde ce cand cine care cat cata cati cate de ce oare daca deci
pot poti poate putem puteti pot vreau vrei vrea vrem vreti am ai are avem aveti au
e este sunt esti suntem sa se si sau dar nici nu da mai doar tot inca deja
la in pe cu din pentru despre fara dupa inainte prin catre spre langa sub peste intre dintre
un o unui unei niste acest aceasta acesta aceste acestia asta asa ala aia acel acea
meu mea mei mele tau ta tai tale lui ei lor nostru noastra nostri noastre vostru voastra dumneavoastra
eu tu el ea noi voi ele il ii le ma te ne va imi iti isi mi mie tie
adaug adaugi adauga adaugam creez creezi creeaza fac faci face facem sterg stergi sterge
schimb schimbi schimba modific modifici modifica vad vezi vede gasesc gasesti gaseste
pun pui pune trimit trimiti trimite platesc platesti plateste inscriu inscrii inscrie
marchez marchezi marcheaza deschid deschide inchid inchide salvez salvezi salveaza
editez editezi editeaza apas apesi apasa intru intri intra ies iesi iese merge mearga
vin vine vina lucreaza functioneaza apare apar arata arat ajuta ajutor multumesc mersi
buna salut hei hello bun ziua seara dimineata rog acum azi maine ieri saptamana luna an zi ora
nou noua noi vechi alt alta alte altul toti toate tota fiecare nimic ceva cineva nimeni aici acolo
aplicatie site pagina buton meniu ecran telefon cont parola email mail setare notificare
lista link cod poza fotografie imagine document fisier factura bani lei ron euro pret plata
card cash numerar abonament copil copii parinte parinti elev elevi sportiv sportivi
antrenor antrenori club cluburi curs cursuri grupa grupe tabara tabere concurs concursuri
activitate activitati locatie locatii sala bazin piscina teren prezenta absenta anunt mesaj
program orar sedinta sedinte inscris inscrisi participant moneda monede problema eroare greseala
firma companie societate srl pfa cui nume persoana fizica juridica
`.split(/\s+/).filter(Boolean);

const SUFFIXES = [
  "urilor", "urile", "ilor", "elor", "ului", "iile", "ile", "lor", "uri",
  "ul", "ii", "le", "ei", "ea", "a", "e", "i", "u",
];

const RELATIVES = new Set([
  "copil", "copilul", "copilului", "copila", "copilei", "copiii", "copiilor",
  "fiul", "fiului", "fiica", "fiicei", "baiatul", "baiatului", "fata", "fetei",
  "elevul", "elevului", "eleva", "elevei", "sportivul", "sportivului",
  "sportiva", "sportivei", "nepotul", "nepotului", "nepoata", "nepoatei",
  "mama", "mamei", "tatal", "tatalui", "parintele", "parintelui",
]);

const POSSESSIVES = new Set([
  "meu", "mea", "mei", "mele", "nostru", "noastra", "nostri", "noastre", "lui",
  "ei", "lor", "dumneavoastra",
]);

const PERSON_MARKERS = new Set(["pe", "lui", "lu", "pentru"]);

// Exact terms only. Keep them out of the stem vocabulary used after person markers.
const PRICE_WORDS = new Set([
  "tarif", "tariful", "tarife", "tarifele", "tarifului", "tarifelor",
  "pret", "pretul", "preturi", "preturile", "pretului", "preturilor",
]);
const PRICE_TERMS = new Set([
  "trebuie", "reduc", "scad", "micsorez", "maresc", "cresc", "majorez",
  "saptamanal", "saptamanala", "saptamanale", "lunar", "lunara", "lunare",
]);

const NAMES_LIKE_COMMON_WORDS = new Set([
  "banea", "banu", "bunea", "candea", "codea", "costea", "costi", "deju",
  "dina", "dinu", "fatu", "golea", "josu", "leia", "lora", "maia",
  "manea", "manu", "mota", "motu", "mutu", "nica", "nicu", "nistea",
  "oprescu", "oprita", "puia", "puiu", "tina", "vestea",
]);

const plain = (text: string) =>
  text.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase();

function stem(word: string): string {
  for (const suffix of SUFFIXES) {
    if (word.endsWith(suffix) && word.length - suffix.length >= 3) {
      return word.slice(0, -suffix.length);
    }
  }
  return word;
}

export type Vocabulary = { words: Set<string>; stems: Set<string> };

export function vocabulary(texts: readonly string[]): Vocabulary {
  const words = new Set([...PRODUCT_WORDS, ...COMMON_WORDS]);
  for (const text of texts) {
    for (const word of text.split(/[^\p{L}\d]+/u)) {
      if (word.length > 0) words.add(plain(word));
    }
  }
  return { words, stems: new Set([...words].map(stem)) };
}

function known(word: string, vocab: Vocabulary): boolean {
  return !NAMES_LIKE_COMMON_WORDS.has(word) &&
    (vocab.words.has(word) || vocab.stems.has(stem(word)));
}

export function mentionsPerson(text: string, vocab: Vocabulary): boolean {
  const original = text.split(/[^\p{L}\d]+/u).filter(Boolean);
  const words = original.map(plain);
  const aboutPrice = words.some((word) => PRICE_WORDS.has(word));
  for (let index = 0; index < words.length; index++) {
    const word = words[index];
    const next = words[index + 1];
    if (
      (/^\p{Lu}\p{Ll}{2,}/u.test(original[index]) ||
        (aboutPrice && /^\p{Lu}{3,}$/u.test(original[index]))) &&
      !known(word, vocab) &&
      !PRICE_WORDS.has(word) && !(aboutPrice && PRICE_TERMS.has(word))
    ) {
      return true;
    }
    if (
      (PERSON_MARKERS.has(word) || (aboutPrice && RELATIVES.has(word))) &&
      next && next.length >= 3 &&
      !known(next, vocab) && !PRICE_WORDS.has(next)
    ) {
      return true;
    }
    if (
      RELATIVES.has(word) && next && POSSESSIVES.has(next) &&
      words[index + 2] && words[index + 2].length >= 3 &&
      !known(words[index + 2], vocab)
    ) {
      return true;
    }
  }
  return false;
}

const CATALOG_VOCABULARY = vocabulary(
  MOTI_GUIDES.flatMap((guide) => [
    guide.title,
    guide.answer,
    guide.destination.label,
    ...guide.phrases,
    ...guide.steps,
  ]),
);

export function isSensitiveQuestion(text: string): boolean {
  return looksSensitive(text) || mentionsPerson(text, CATALOG_VOCABULARY);
}

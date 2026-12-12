import { MOTI_GUIDES } from "../_shared/moti/catalog.ts";
import { looksSensitive } from "../_shared/moti/privacy.ts";

const ALWAYS_KNOWN = [
  "motion", "moti", "romania", "românia", "google", "apple", "android", "ios",
  "iphone", "stripe", "qr", "pdf", "gpx", "excel", "whatsapp", "facebook",
  "instagram", "gmail", "chrome", "safari",
];

const RELATIVE =
  /\b(copil|copilul|copilului|copila|copilei|copiii|copiilor|fiul|fiului|fiica|fiicei|baiatul|baiatului|fata|fetei|elevul|elevului|eleva|elevei|sportivul|sportivului|sportiva|sportivei|nepotul|nepotului|nepoata|nepoatei|mama|mamei|tatal|tatalui|parintele|parintelui)\s+(meu|mea|mei|mele|nostru|noastra|nostri|noastre|lui|ei|lor|dumneavoastra)\s+([a-z]{3,})/;

const NOT_A_NAME = new Set([
  "are", "este", "care", "nu", "vrea", "poate", "trebuie", "merge", "vine",
  "face", "ar", "nou", "noua", "mic", "mica", "mare", "din", "dintr", "pentru",
  "sau", "si", "la", "cu", "de", "pe", "in", "s", "sa", "se", "va",
  "doreste", "participa", "inscris", "inscrisa", "absent", "absenta", "prezent",
  "prezenta", "a", "o", "un", "una", "e", "era", "fost", "isi", "si-a",
]);

const plain = (text: string) =>
  text.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase();

export function knownWords(texts: readonly string[]): Set<string> {
  const words = new Set(ALWAYS_KNOWN);
  for (const text of texts) {
    for (const word of text.split(/[^\p{L}\d]+/u)) {
      if (word.length > 0) words.add(plain(word));
    }
  }
  return words;
}

export function mentionsPerson(text: string, known: ReadonlySet<string>): boolean {
  const relative = RELATIVE.exec(plain(text));
  if (relative && !NOT_A_NAME.has(relative[3])) return true;
  const sentences = text.split(/[.!?\n]+/);
  for (const sentence of sentences) {
    const words = sentence.trim().split(/[^\p{L}\d-]+/u).filter(Boolean);
    for (let index = 1; index < words.length; index++) {
      const word = words[index];
      if (!/^\p{Lu}\p{Ll}{2,}/u.test(word)) continue;
      if (!known.has(plain(word))) return true;
    }
  }
  return false;
}

const CATALOG_WORDS = knownWords(
  MOTI_GUIDES.flatMap((guide) => [
    guide.title,
    guide.answer,
    guide.destination.label,
    ...guide.phrases,
    ...guide.steps,
  ]),
);

export function isSensitiveQuestion(text: string): boolean {
  return looksSensitive(text) || mentionsPerson(text, CATALOG_WORDS);
}

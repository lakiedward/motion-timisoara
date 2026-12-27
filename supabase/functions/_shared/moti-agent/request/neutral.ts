import { openWords } from "../outgoing.ts";
import { fold } from "./text.ts";

export const unit =
  "(?:de\\s+)?(?:lei|leu|ron|euro?|bani|loc|locuri\\w*|participant\\w*|persoane|copii|elevi|sportivi|procente?|la suta|ore|ora|minute?|min|h|zile|sedinte|seara|dimineata)\\b|%|€|\\$|:\\d|[.,]\\d|-\\d|\\s*(?:si|fara)\\s+(?:jumatate|jumate|un\\s+sfert|\\d)";
export const bare = `(?![\\da-z])(?!\\s*(?:${unit}))`;
export const joint =
  "(?!(?:la|de|din|cu|pe|ora|orele|si|sau|pentru|pune|fa|max|maxim|minim|lasa|muta|luni|marti|miercuri|joi|vineri|sambata|duminica|nr|numarul|e|este|sunt|are|sa|va|costa|incep\\w*|termin\\w*|tine|pret\\w*|tarif\\w*|avans\\w*|loc\\w*|lei|ron|capacitate\\w*|gratis|gratuit\\w*|grupa|curs\\w*|dar|iar|apoi|spre|dupa|doar|numai|acum|plus|suta|sute|circa|aproximativ|vreo|fix|[a-z]+sprezece|[a-z]{3,}zeci)\\b)";
export const sport =
  "(?:inot|tenis|fotbal|minifotbal|baschet|volei|handbal|karate|judo|aikido|taekwondo|box|lupte|scrima|dans|balet|zumba|yoga|pilates|fitness|ciclism|alergare|atletism|gimnastica|triatlon|schi|snowboard|patinaj|hochei|rugby|polo|badminton|canotaj|caiac|escalada|sah|robotica|role|echitatie|tir)";
const counted =
  "(?:un|una|doi|doua|trei|patru|cinci|sase|sapte|opt|noua|zece|[a-z]+sprezece|[a-z]{3,}zeci(?:\\s+si\\s+(?:un|una|unu|doi|doua|trei|patru|cinci|sase|sapte|opt|noua))?)";
const count = `(?:\\d{1,2}|${counted})`;
const month =
  "(?:ianuarie|februarie|martie|aprilie|iunie|iulie|august|septembrie|octombrie|noiembrie|decembrie|ian|feb|mar|apr|iun|iul|aug|sept?|oct|noi|nov|dec|mai(?!\\s+(?:mult|putin|mic|mar|ieftin|scump|devreme|tarziu|sus|jos|lung|scurt)))\\b\\.?";
const year = "20[12]\\d(?!\\d)";
const dated =
  `(?:${count}|intai|prima|1\\s*-?\\s*i)\\s+(?:a\\s+lunii\\s+)?${month}(?:\\s+${year})?`;
const part = `(?:\\d{1,2}|${counted}|intai)(?:\\s+${month})?`;
const digital =
  `(?:0?[1-9]|[12]\\d|3[01])[./-](?:0[1-9]|1[0-2])(?:[./-](?:20)?[12]\\d)?(?![\\d:])`;
const until = "(?:pana\\s+)?(?:la|pe|in)";
const offer =
  "(?:curs|taber|tabar|activitat|antrenament|concurs|competiti|turne|grup|editi|sezon|vacant|campionat|festival|scoala de)\\w*";

const dates = [
  `(?<!\\b(?:ora|orele|maxim|max|minim)\\s+)\\b${count}\\s*[-–—]\\s*${dated}`,
  `\\bintre\\s+${part}\\s+si\\s+${dated}`,
  `\\bde\\s+la\\s+${part}\\s+(?:pana\\s+)?la\\s+${dated}`,
  `\\b(?:din|de\\s+pe)\\s+${part}\\s+${until}\\s+${dated}`,
  `\\b(?:perioad\\w*|datele|zilele)\\s+(?:de\\s+|din\\s+|:\\s*)?\\d{1,2}\\s*[-–—]\\s*\\d{1,2}${bare}`,
  `(?<!\\b(?:maxim|max|minim|ora|orele|pret\\w*|avans\\w*)\\s+)\\b${dated}`,
  `\\b(?:pe|din|in|data|perioad\\w*|de|pana)\\s*:?\\s+${digital}(?:\\s*(?:[-–—]|pana\\s+(?:la|pe)|si)\\s*${digital})?`,
  "\\b\\d{1,2}[./-]\\d{1,2}[./-]20[12]\\d(?!\\d)",
  "\\b20[12]\\d-\\d{2}-\\d{2}(?!\\d)",
  `\\bdata\\s+de\\s+${count}${bare}`,
  `\\b${year}\\s*[-–—/]\\s*(?:${year}|\\d{2}(?!\\d))(?!\\s*(?:${unit}))`,
  `\\b(?:in|din|anul|anului|vara|verii|iarna|iernii|toamna|toamnei|primavara|primaverii|pentru|sezonul|editia|${month})\\s+${year}(?!\\s*(?:${unit}))`,
  `\\b${offer}\\b(?:\\s+(?!(?:la|max\\w*|e|este|costa|pret\\w*|avans\\w*)\\s+\\d)[a-z]+){0,6}\\s+${year}(?!\\s*(?:${unit}))`,
];
const lengths = [
  `\\b${count}(?:\\s*(?:[-–—]|sau)\\s*${count})?\\s+(?:de\\s+)?(?:zile|nopti|saptamani|weekenduri)\\b`,
  `\\b(?:de|timp\\s+de|pentru|dureaz\\w*|tine|fiecare|la)\\s+${count}\\s+luni\\b(?!\\s+(?:la|ora|dimineata|seara))`,
  `\\b(?:de\\s+)?${count}(?:\\s*(?:[-–—]|sau)\\s*${count})?\\s+ori\\b`,
  `\\b${count}\\s+(?:sedinte|antrenamente|lectii|curs\\w*|intalniri)\\s+(?:pe|in\\s+fiecare)\\s+(?:saptaman|luna)\\w*`,
  `\\b${count}\\s+(?:cursuri|tabere|grupe|ateliere|excursii|activitati|antrenori|instructori|probe|echipe|niveluri|nivele|trasee|jocuri|locatii|sali|bazine|terenuri)\\b`,
  `\\b${count}\\s*(?:km|kilometri|metri|m|k)\\b`,
];
const ranks = [
  `\\b${sport}\\s+\\d\\s?x\\s?\\d(?!\\d)`,
  `\\bclas(?:a|ele|elor)\\s+(?:a\\s+)?\\d{1,2}(?:\\s*-\\s*a\\b)?(?:\\s*(?:[-–—]|si)\\s*(?:a\\s+)?\\d{1,2}(?:\\s*-\\s*a\\b)?)?${bare}`,
  `\\b(?:a|al)\\s+\\d{1,2}\\s*-\\s*(?:a|lea)\\b`,
  `(?<!\\b(?:maxim|max|minim|cel\\s+mult)\\s+)\\b(?:nivel(?:ul)?|seria|modul(?:ul)?|editia|etapa|faza|liga|divizia|ziua|under)\\s+\\d{1,2}${bare}`,
  `(?<!\\b(?:maxim|max|minim|cel\\s+mult)\\s+)\\bgrupa\\s+\\d${bare}`,
];
const years = [
  `\\b\\d{1,2}\\s*(?:[-–—]|la|si)\\s*\\d{1,2}\\s+(?:de\\s+)?ani\\b`,
];
const days = [...dates.slice(0, 4), dates[5], `\\b${month}\\s+${count}\\b`].map(
  (source) => new RegExp(source, "g"),
);
const offerNoun =
  "(?:grup[ae]|locati[ae]|adres[ae]|sal[ae]|tabar[ae]|tabara|activitate[a]?|sedint[ae]|ofert[ae]|propunere[a]?|descriere[a]?|denumire[a]?|categori[ae]|perioad[ae]|poz[ae]|imagine[a]?|galeri[ae]|regul[ae]|copert[ae])";
const renewed = `(?:o|una|${offerNoun})`;
export const offerAfter = (rest: string) =>
  new RegExp(`^\\s+${offerNoun}\\b`).test(rest);
export const offerBefore = (gap: string) =>
  new RegExp(`\\b${offerNoun}\\s+$`).test(gap);
const written = [
  "\\b(?:unu|doi|(?<!\\ba\\s)doua|trei|patru|cinci|sase|sapte|opt|zece|[a-z]+sprezece|(?:doua|trei|patru|cinci|sai|sapte|opt|noua)zeci|suta|sute|mie|mii)(?:\\s+si\\s+(?:un|una|unu|noua))?\\b",
  "\\b(?:nr|no|numar(?:ul)?|bl|bloc(?:ul)?|sc|scara|et|etaj(?:ul)?|ap|apartament(?:ul)?)\\b\\.?\\s*(?:un|una|noua)\\b",
  `(?<!\\b${renewed}\\s+)\\bnoua\\b(?!\\s+${renewed}\\b)`,
].map((source) => new RegExp(source, "g"));
const found = (message: string, patterns: RegExp[]) =>
  patterns.flatMap((pattern) =>
    [...fold(message).matchAll(pattern)].map((match) => ({
      start: match.index,
      end: match.index + match[0].trimEnd().length,
    }))
  );
export const calendar = (message: string) => found(message, days);
export const numbersInWords = (message: string) => found(message, written);
const neutral = [...dates, ...lengths, ...ranks, ...years].map((source) =>
  new RegExp(source, "g")
);
export const blank = (text: string, pattern: RegExp) =>
  text.replace(pattern, (found) => "¤".repeat(found.length));
export const withoutNeutral = (text: string) => neutral.reduce(blank, text);

const level =
  "(?:copii|juniori|seniori|adulti|incepatori|avansati|mici|mari|intensiv|recreativ|performanta|kids|pro|start|club|mixt|nou|noua|de|pentru|si|cu)";
const titleNumber = new RegExp(
  `\\b(?:curs(?:ul|ului)?|tabar[aă]|tabere[i]?|activitat(?:e|ea|ii)|antrenament(?:ul|ului)?|concurs(?:ul|ului)?|grup(?:a|ei)|atelier(?:ul)?)\\s+(?:nou[a]?\\s*:?\\s*)?(?:de\\s+)?["„“«]?((?:[a-z]+\\s+){1,4})(\\d{1,3})(?:\\s*["”»])?${bare}`,
  "g",
);
const setting =
  /\b(?:mut\w*|pun\w*|schimb\w*|modific\w*|set\w*|trec\w*|las\w*|vreau\s+(?!un\b|o\b|sa\s+cre)|maxim|max|minim)\b/;
const making = /\b(?:cree\w*|creez|creem|adaug\w*|fa|facem|deschid\w*)\b/;
const spoken = new RegExp(
  "^(?!(?:cresc|crest|mar[ei]|scad|redu|urc|cobo|limit|ajung|plus|minus)[a-z]*$)" +
    joint + "[a-z]+$",
);

export function withoutTitleNumber(message: string, text: string) {
  const source = message.normalize("NFC"), shouting = !/\p{Ll}/u.test(source);
  for (const match of text.matchAll(titleNumber)) {
    const [whole, words, number] = match;
    const from = match.index + whole.indexOf(words);
    const end = match.index + whole.length;
    const list = [...words.matchAll(/[a-z]+/g)];
    const word = new RegExp("^" + joint + "[a-z]+$");
    const known = list.map((w) => {
      const capital = !shouting &&
        /^\p{Lu}/u.test(source.slice(from + w.index));
      return {
        strong: capital && word.test(w[0]) ||
          new RegExp("^" + sport + "$").test(w[0]),
        weak: new RegExp("^" + level + "$").test(w[0]) ||
          word.test(w[0]) && !openWords.has(w[0]),
      };
    });
    if (
      !known.some((w) => w.strong) ||
      known.some((w) => !w.strong && !w.weak) ||
      /\b(?:de|pentru|si|cu)\s+$/.test(words)
    ) continue;
    const clause = text.slice(0, match.index).split(/[,.;!?]/).at(-1)!;
    const last = /^\s*(?:$|[,.;!?])/.test(text.slice(end));
    if (
      Number(number) > 6 &&
      (setting.test(clause) && last ||
        /^grup/.test(whole) && !making.test(clause))
    ) continue;
    text = text.slice(0, from) + "¤".repeat(end - from) + text.slice(end);
  }
  for (
    const match of source.matchAll(
      /(?<![\p{L}\p{M}])(\p{Lu}[\p{L}\p{M}]+)\s+20[12]\d(?!\d)/gu,
    )
  ) {
    const end = match.index + match[0].length;
    if (
      shouting || setting.test(fold(match[1])) ||
      making.test(fold(match[1])) || !spoken.test(fold(match[1])) ||
      new RegExp("^\\s*(?:" + unit + ")").test(text.slice(end))
    ) continue;
    text = text.slice(0, match.index) + "¤".repeat(match[0].length) +
      text.slice(end);
  }
  return text;
}

const street =
  "(?:strada|strazii|str\\.?|stradut[ae]|bulevard(?:ul|ului)?|b-?dul\\.?|bd\\.?|blvd\\.?|b\\.?\\s?dul|calea|caii|aleea|aleii|piata|pietei|piateta|sos(?:eaua|elei)|sosea|sos\\.|splai(?:ul|ului)?|fundatura|prelungirea|cartier(?:ul|ului)?)";
const houses =
  `(?:\\d{1,4}(?:\\s*[/-]\\s*\\d{1,3})?(?:\\s?[a-h])?(?:\\s*bis)?|${counted})`;
const label =
  "(?:nr|no|numar(?:ul)?|bl|bloc(?:ul)?|sc|scara|et|etaj(?:ul)?|ap|apt|apart|apartament(?:ul)?|corp(?:ul)?|interfon|cod(?:ul)?\\s+postal|parter)";
const address = new RegExp(
  `(?:\\b(?:numar(?:ul)?|nr)\\b\\.?\\s*${houses}[\\s,]+(?:(?:de\\s+)?pe\\s+|din\\s+)?)?(?<![a-z])${street}(?:\\s+|(?<=\\.))(?:(?:lt|gen|col|cpt|dr|prof|sf|ing|av|mr)\\.\\s*)?(?:\\d{1,2}\\s+(?:${month}|[a-z]+)(?:\\s+(?:din\\s+)?(?:19|20)\\d\\d)?|(?:${joint}[a-z]+[.-]?\\s*){0,5})(?:\\s*(?:din\\s+)?1[89]\\d\\d)?(?:\\s*${houses}${bare})?(?:[\\s,]*(?:la\\s+(?=numar|nr))?\\b${label}\\b\\.?\\s*(?:${houses}|[a-z]?\\d{1,6}[a-z]?|[a-z])${bare})*`,
  "g",
);
const lone = new RegExp(
  `${street}[^.;!?]*?,\\s*\\bnoua(?=\\s*(?:$|[,.;!?]))`,
  "g",
);
export const addresses = (message: string) => found(message, [address, lone]);
export function withoutAddress(text: string) {
  return blank(text, address);
}

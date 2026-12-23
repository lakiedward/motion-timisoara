import { openWords } from "../outgoing.ts";
import { possibleName } from "./names.ts";
import { described, fold, titled } from "./text.ts";

const targets = new Map(
  `curs cursul cursuri cursului tabără tabere taberei activitate
  activitatea ședință ședința ședințe antrenament antrenamentul antrenamente
  grupa locuri locurile prețul avansul luni marți miercuri joi vineri
  sâmbătă duminică dimineața seara săptămână săptămâna participanți
  capacitatea începe începutul începători descrierea locația numele
  vreau schimbă modifică adaugă creează crește scade
  înot fotbal baschet tenis volei handbal karate gimnastică atletism
  ianuarie februarie martie aprilie iunie iulie septembrie octombrie
  noiembrie decembrie procent`.split(/\s+/).map((word) => [fold(word), word]),
);
const dated =
  /^(?:luni|marti|miercuri|joi|vineri|sambata|duminica|ianuarie|februarie|martie|aprilie|iunie|iulie|septembrie|octombrie|noiembrie|decembrie)$/;
const ambiguous = new Set(
  `ilie saara vineru tabaru schimbu marta martin martina martha marit marita marian marin mario marius mara
  mari maria marti martie luca lucia lucu luna lina luiza curt curta curte
  cursa curse cusut sara serena sera seama sevara seria seara serafina
  vinerii vinuri vineti viner tabla tabele tabel taverna tanara karina
  karen karla iulia iuliana iulian iulius iuliu iuli aprilia june grup grua
  gruia grupat numere numeri scute scate scame scade scada scafe scare
  creasta cresta cresc crestet crestat crestin cresti tenisi tennis danis
  denis deniz valei voleu voley procese inox intr jocuri locuit locuiri
  avansuri preturi pretuit pretuiul inceput sedinte sambatel`
    .split(/\s+/),
);
const naming =
  /\b(?:numele|titlul|denumirea|redenum\w*|numest\w*|locati\w*|sala|bazin\w*|teren\w*|arena|parcul|strada|club\w*|antrenor\w*)\b[^.;,!?]*$/;
const personal = /\b(?:lui|cu|al|ai|ale|domnul|doamna|familia)\s+$/;

function near(word: string, target: string) {
  const gap = target.length - word.length;
  if (Math.abs(gap) > 1 || word[0] !== target[0]) return false;
  let i = 0;
  while (i < word.length && word[i] === target[i]) i++;
  if (gap === 0) {
    const swapped = word[i] === target[i + 1] && word[i + 1] === target[i] &&
      word.slice(i + 2) === target.slice(i + 2);
    return swapped ||
      target.length > 5 && i > 1 && i < word.length - 2 &&
        !dated.test(target) && word.slice(i + 1) === target.slice(i + 1);
  }
  if (gap < 0) {
    return word.slice(i + 1) === target.slice(i) &&
      (word[i] === word[i - 1] ||
        target.length > 5 && i < target.length - 1 && !dated.test(target));
  }
  return target.length > 5 && i < target.length - 1 && !dated.test(target) &&
    word.slice(i) === target.slice(i + 1);
}

export function corrected(
  message: string,
  known: readonly string[] = [],
) {
  const local = [described(message), titled(message)];
  const kept = new Set(known.flatMap((name) => fold(name).split(/[^a-z\d]+/)));
  const shouting = !/\p{Ll}/u.test(message);
  const quoted = [...message.matchAll(/["„“«][^"„”“«»]*["”“»]/gu)].map((m) =>
    [m.index, m.index + m[0].length] as const
  );
  return message.replace(/(?<![\p{L}\p{M}\d])\p{L}{4,}(?![\p{L}\p{M}\d])/gu, (
    word,
    at: number,
  ) => {
    const plain = fold(word), before = fold(message.slice(0, at));
    if (
      openWords.has(plain) || ambiguous.has(plain) || kept.has(plain) ||
      possibleName(plain) ||
      local.some((span) => span && at >= span.start && at < span.end) ||
      quoted.some(([start, end]) => at > start && at < end) ||
      naming.test(before) || personal.test(before) ||
      /^\p{Lu}/u.test(word) && !shouting && !/(?:^|[.!?]\s+)$/.test(before)
    ) return word;
    const titleAt = /\b(?:cursul|grupa|tabara|activitatea)\s+$|:\s*$/.test(
      before,
    );
    const matches = [...targets.keys()].filter((target) =>
      near(plain, target) && (!titleAt || dated.test(target))
    );
    if (matches.length !== 1) {
      return word;
    }
    const result = targets.get(matches[0])!;
    return shouting
      ? result.toUpperCase()
      : /^\p{Lu}/u.test(word)
      ? result[0].toUpperCase() + result.slice(1)
      : result;
  });
}

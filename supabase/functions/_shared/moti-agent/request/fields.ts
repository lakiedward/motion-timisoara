import { sport } from "./neutral.ts";
import { isTown } from "./places.ts";
import { described, fold } from "./text.ts";

type Span = { start: number; end: number };
export type Fields = { name?: Span; location?: Span };

const day =
  "(?:lun(?:i|ea)|mart(?:i|ea)|miercur(?:i|ea)|jo(?:i|ia)|viner(?:i|ea)|sambat[a]?|duminic[a]?)";
export const people =
  "(?:copii|copiii|juniori|adulti|elevi|tineri|incepatori|avansati|seniori|fete|baieti|prescolari|adolescenti|bebelusi|toti|mame|parinti|familii)";
export const offer =
  "(?:curs(?:u|ul)?|grupa|grupe|tabar[a]|activitat(?:e|ea)|antrenament(?:ul)?)";
export const venue =
  "(?:sala|salii|sali|bazin(?:ul|u)?|piscina|teren(?:ul|u)?|stadion(?:ul)?|parc(?:ul|u)?|padurea|cabana|pensiunea|hotel(?:ul)?|baza|arena|scoala|liceul|colegiul|club(?:ul)?|complex(?:ul)?|strand(?:ul)?|lacul|casa|centrul|patinoar(?:ul)?|velodrom(?:ul)?|studio(?:ul)?|biblioteca|piata|palatul|academia|poiana|muntii|muntele|valea|plaja|strada)";
const detail =
  `(?:zi(?:ua|lele)?\\s+(?:de\\s+)?(?:e|este|sa|${day})|(?:doar|numai|chiar|exact|probabil|poate|eventual|cam)\\s+(?:${day}|la|in|pe|de|\\d)|care|unde|cand|ora|orele|maxim|max|minim|incep(?:e|em|and)?|cost\\w*|pret\\w*|avans(?:ul)?|locuri|locul|locatia|locatie|vreau|se|e|este|are|va|sa|ii|numit[a]?|intitulat[a]?|descrier\\w*|din\\s+(?:${day}|\\d)|dimineata|seara|dupa|intre|pana|langa|vizavi|aproape|provizoriu|temporar|zilnic|saptamanal|in\\s+fiecare|(?:in\\s+|pe\\s+)?${day}|in\\s+(?:ianuarie|februarie|martie|aprilie|mai|iunie|iulie|august|septembrie|octombrie|noiembrie|decembrie))\\b`;
const boundary = new RegExp(
  `[,.;:!?\\n¤§"„”“«»()]|\\s[-–—]\\s|(?<!\\sde)\\s+(?=${detail}|\\d|(?:si|iar|dar)\\s+(?:(?:la|in|pe|cu|pune|punem|fa|facem|adauga|tine|tinem|plecam|plec|mergem|merg|mutam|muta|stam|avem|vreau|vrem|schimba|lasa|cazam|incepem|jucam|invatam)\\b(?!\\s+(?:si|impreuna)\\b)|${detail}|\\d)|la\\s+(?:mine|noi|sala|bazin|ora|orele)\\b|de\\s+la\\s+(?:ora\\s+)?\\d|cu\\s+(?:\\d|pret|loc|plata|avans|descrier|nume))`,
);
const months =
  "(?:ianuarie|februarie|martie|aprilie|mai|iunie|iulie|august|septembrie|octombrie|noiembrie|decembrie)";
const nameDetail =
  `(?:zi(?:ua|lele)?\\s+(?:de\\s+)?(?:e\\s|este\\s|${day})|(?:doar|numai|chiar|exact|probabil|poate|eventual|cam)\\s+(?:${day}|la\\s|in\\s|pe\\s|de\\s+la|\\d)|(?:ora|orele|maxim|max|minim|intre|pana\\s+la)\\s+\\d|incep(?:e|em|and)\\s+(?:de|pe|la|din|in|${day}|\\d)|(?:cost\\w*|pret\\w*|avansul|locul|locatia|locatie|locuri|descrier\\w*|numit[a]?|intitulat[a]?)\\b|se\\s+(?:tine|face|desfasoara|va)|(?:e|este|va\\s+fi)\\s+(?:la|in|pe|de|${day})\\b|are\\s+(?:loc|\\d)|din\\s+(?:${day}|\\d)|in\\s+fiecare\\s+${day}|(?:in\\s+|pe\\s+)?${day}\\b|(?:in|din|prin)\\s+${months}\\b)`;
const nameEnd = new RegExp(
  `[,.;:!?\\n¤§"„”“«»()]|\\s[-–—]\\s|(?<!\\sde)\\s+(?=${nameDetail}|\\d|(?:si|iar|dar)\\s+(?:(?:la|in|pe|cu|pune|punem|fa|facem|adauga|tine|tinem|plecam|plec|mergem|merg|mutam|muta|stam|avem|vreau|vrem|schimba|lasa|cazam|incepem)\\b(?!\\s+(?:si|impreuna)\\b)|${nameDetail}|\\d)|la\\s+(?:mine|noi|sala|bazin)\\b|cu\\s+(?:\\d|pret|loc|plata|avans|descrier|nume))`,
);
const units =
  /^\s+\d+(?:[.,:]\d+)?\s*(?:[-–—]\s*\d+\s*)?(?:de\s+)?(?:lei|ron|euro|loc|zile|nopti|ore|min|ani|copii|persoane|sedinte|saptamani)/;
const nameBoundary = new RegExp(
  `${nameEnd.source}|(?<!\\b(?:de|din|la|in|pe|si|${venue}))\\s+(?=${venue}\\s+[a-z])`,
);
const bareBoundary = new RegExp(`${nameBoundary.source}|\\s+de\\s+${day}\\b`);
const generic = new RegExp(
  `^(?:(?:${sport}|${people}|mic[a]?|mici|mare|mari|medie|mijlocie|sport\\w*|vara|iarna|munte|performanta|avansata|incepatoare|deschis[a]?|gratuit[a]?|intensiv[a]?|online|nou[a]?|de|pentru|si|cu|la|in|pe)\\b\\s*)+$`,
);
const naming = [
  `\\b(?:numit[aei]?|intitulat[aei]?|botezat[a]?)\\s+`,
  `\\bse\\s+(?:numeste|numeasca|cheama)\\s+`,
  `\\b(?:numeste|numeasca)\\s+(?!(?:in|ca|cursul|grupa|tabara|activitatea)\\b)`,
  `\\b(?:redenum\\S*|numest\\S*|boteaz\\S*)\\s+(?:[a-z]+\\s+)?(?:in|ca)\\s+`,
  `\\b(?:titlul|numele|denumirea|titlu|nume|denumire)(?:\\s+(?:cursului|grupei|taberei|activitatii|nou[a]?))?\\s+(?:(?:in|e|este|sa\\s+fie|va\\s+fi)\\s+)?`,
  `\\b(?:(?:ii|i|o)\\s+(?:zicem|spunem)|zi-i|spune-i)\\s+`,
].map((source) => new RegExp(source));
const labelled =
  /\b(?:titlul|numele|denumirea|titlu|nume|denumire)(?:\s+(?:cursului|grupei|taberei|activitatii|nou[a]?))?\s*:\s*/;
const listed = new RegExp(`\\b${offer}(?:\\s+nou[a]?)?\\s*:\\s*`);
const bare = new RegExp(
  `\\b(${offer})\\s+(?:nou[a]?\\s+)?(?!(?:de|pentru|cu|la|in|pe|din|ca|nou[a]?|se|e|este|sa|care|are|va|si|sau|nu|dar|mai|${day})\\b)(?=[a-z])`,
);
const rejected =
  /\b(?:nu|fara|nici|niciodata|deloc|decat|cazare|cazarea|echipament\w*|parcare|parcam|parcarea|cumpar\w*|inscri\w*|detalii|informatii|plecare|plecarea|intalnire|intalnirea|transport|transportul)\b[^,.;!?¤]*/g;
const either = /\b(?:sau|ori)\b/;
const link = /(?<!\bde\s)(?<![a-z\d])(?:la|in|pe)\s+/g;
const seasons =
  /^(?:craciun|paste|revelion|rusalii|facebook|instagram|aer|natura|romania|vacanta|weekend|ianuarie|februarie|martie|aprilie|mai|iunie|iulie|august|septembrie|octombrie|noiembrie|decembrie)\b/;
const spoken = new RegExp(
  `(?<!\\sde)\\s+(?:(?:si|iar|dar)\\s+[a-z]+(?:am|em|im|esc|eaza|ez)|sa|care|unde|cand|e|este|are|va|ii|se|dupa|langa|vizavi|aproape|seara|dimineata|zilnic|saptamanal|provizoriu|temporar|in\\s+fiecare|maxim|minim|pana|[a-z]+-(?:l|o|i|le)|ziua|zilele|${day}|tine|dureaza|trece|costa|repeta|as|ar|mereu|gratuit[a]?|online|nivel\\w*|devine|merge|vine|pleaca|urmeaza|ramane|exista|contine|include|cere|necesita|ofera|primeste|organizat[a]?|sustinut[a]?|predat[a]?|disponibil[a]?|valabil[a]?|destinat[a]?|dedicat[a]?|adresat[a]?|obligatoriu|program\\w*|sedinte|doar|numai|azi|acum|deja|inca|eventual|probabil|cam|poate|pot|trebuie|vreau|vrem|vom|vor|voi|sunt|avem|daca|fiindca|deoarece|pentru\\s+ca|te\\s+rog|mersi|multumesc|saptamana|luna|viitoare)(?![a-z-])`,
);
const muddled = new RegExp(
  `\\d|\\s(?:de|la|in|pe|cu|din|si|iar|dar|pentru|a|al|ale|ca|prin)$|\\sgrupa\\b|\\b(?:ca|in\\s+loc|ce|ok|okay|bine|rapid|repede|urgent|pls|plz|merci|super|perfect|weekend|anul|afara|interior|exterior|aer\\s+liber|parter|etaj|maine|poimaine|restul|gata|plata|antrenor\\w*|lunar|anual|altfel|perioada|tinut[a]?|max|lei|ron|avans\\w*|locuri|o\\s+data|ori)\\b|\\s(?:vara|iarna|toamna|primavara)\\b|\\sde\\s+${day}\\b|\\s${sport}$|\\spentru\\s.*\\spentru\\s`,
);
const joining = /^(?:de|la|in|pe|din|si|pentru|spre|prin|sub)$/;
const open =
  /^(?:de|o|il|ii|nu|inca|vedem|stabil\w*|aleg\w*|urmeaza|la|al|alta|alt|eu|voi|vreau|mai|n-am|tbd|acelasi|aceeasi)\b/;
const owned = /\b(?:nostru|noastra|meu|mea|tau|ta|acela|aceea|asta|acesta)\b/;
const outdoors = new RegExp(
  `^(?:in|pe)\\s+(?:(?:padurea|valea|muntii|muntele|parc(?:ul|u)?|lacul|plaja|piata|strada|casa|poiana)\\b|(?!${venue}\\b))`,
);
const isVenue = new RegExp(`^(?:noua\\s+)?${venue}\\s+\\S`);

export function readFields(message: string): Fields {
  const about = described(message);
  let plain = fold(message);
  const hide = ({ start, end }: Span, by = "¤") => {
    plain = plain.slice(0, start) + by.repeat(end - start) + plain.slice(end);
  };
  if (about) hide(about);
  const small = message === message.toLowerCase();
  const shown = (span: Span) => message.slice(span.start, span.end);
  const tidy = (start: number, end: number): Span | undefined => {
    while (start < end && /\s/.test(message[start])) start++;
    while (end > start && /\s/.test(message[end - 1])) end--;
    return end > start ? { start, end } : undefined;
  };
  const until = (start: number, pattern: RegExp) => {
    const stop = plain.slice(start).search(pattern);
    return tidy(start, stop < 0 ? plain.length : start + stop);
  };
  const capital = (span: Span) => /^\p{Lu}/u.test(shown(span));

  let unclear = false;
  function place(start: number, sure: boolean): Span | undefined {
    const rest = plain.slice(start);
    const numbered = new RegExp(
      `^(?:${venue}|(?:scoala|liceul|colegiul|gradinita|strada)(?:\\s+[a-z]+){1,3})\\s+\\d{1,3}(?=\\s*(?:$|[,.;!?]|\\s${day}))`,
    ).exec(rest);
    if (numbered) return { start, end: start + numbered[0].length };
    const span = until(
      start,
      new RegExp(
        `${boundary.source}|(?<!\\sde)\\s+(?:la|in|pe)\\s|\\s+(?:si|cu|pentru|din\\s+[a-z]+\\s+in|iar|dar|o|i|un)\\s`,
      ),
    );
    if (!span) return;
    const value = fold(shown(span));
    const partial = /\bnr$/.test(value) ||
      /^\s+\d{1,2}\s*(?:$|[,.;!?])/.test(plain.slice(span.end));
    unclear ||= partial;
    if (
      partial ||
      new RegExp(`^${day}\\b`).test(value) ||
      open.test(value) || seasons.test(value) || owned.test(value) ||
      spoken.test(value) ||
      new RegExp(`^${venue}\\s+de\\s+(?!la\\b)[a-z]+$`).test(value) &&
        !/\p{Lu}/u.test(shown(span).slice(1))
    ) return;
    return isVenue.test(value) || isTown(value) ||
        (sure && small || !small && capital(span)) && !generic.test(value) &&
          !new RegExp(`^${venue}$`).test(value)
      ? span
      : undefined;
  }
  const vague = (span: Span) =>
    open.test(fold(shown(span))) || !small && !capital(span);
  const loosely = (span: Span) => {
    const value = shown(span);
    if (!/\s/.test(value)) return false;
    if (/^\s*[,.;:!?]/.test(plain.slice(span.end))) return false;
    return !/(?:^|\s)\p{Ll}/u.test(message) || value === value.toUpperCase() ||
      value.split(/\s+/).slice(1).some((word, index, words) =>
        /^\p{Ll}/u.test(word) &&
        (index === words.length - 1 || !joining.test(fold(word)))
      );
  };
  function placeInside({ start, end }: Span) {
    let guess: { at: number; sure: boolean } | undefined;
    for (const match of plain.slice(start, end).matchAll(link)) {
      const at = start + match.index;
      const found = place(at + match[0].length, false);
      if (!found || at <= start) continue;
      const value = fold(shown(found));
      const sure = (isVenue.test(value) || isTown(value)) &&
        !outdoors.test(plain.slice(at));
      if (sure) return { at, sure };
      guess ??= { at, sure };
    }
    return guess;
  }
  const direct = new RegExp(
    `(?<![a-z¤§])(?<!\\b(?:din|de|de la|la|langa|vizavi de|aproape de|spatele|fata|fosta|fostul|cu|pentru|lui|spre|a|al)\\s)${venue}\\s`,
    "g",
  );
  function placesNow() {
    const places: Span[] = [];
    const add = (span?: Span) => {
      if (
        span && !places.some((p) => p.start < span.end && span.start < p.end)
      ) places.push(span);
    };
    for (const match of plain.matchAll(link)) {
      add(place(match.index + match[0].length, false));
    }
    for (const match of plain.matchAll(direct)) {
      const span = place(match.index, false);
      if (span && isVenue.test(fold(shown(span)))) add(span);
    }
    return places;
  }
  const statedAt = () =>
    /(?<!\b(?:are|au|in|un|pe|nu)\s)\bloc(?:ul|atia|atie)?\s*(?::\s*|\s(?:e|este|sa\s+fie|va\s+fi|in)\s+|\s+)(?:(?:la|in|pe)\s+)?/
      .exec(plain);
  function elsewhere(span: Span) {
    const before = plain, partial = unclear;
    hide(span, "§");
    const stated = statedAt();
    const found = placesNow().length > 0 ||
      !!stated && !!place(stated.index + stated[0].length, true);
    plain = before;
    unclear = partial;
    return found;
  }

  let name: Span | undefined;
  const quotes = [...plain.matchAll(/["„“«]([^"„”“«»¤]+)["”“»]/g)];
  if (quotes.length === 1) {
    const at = quotes[0].index;
    const before = plain.slice(0, at);
    if (
      !new RegExp(
        `\\b(?:la|in|pe|din|loc\\w*|${venue})\\s*:?\\s*$`,
      ).test(before)
    ) name = tidy(at + 1, at + quotes[0][0].length - 1);
  }
  let doubtful = quotes.length > 1;
  if (!name && !doubtful) {
    const cue = labelled.exec(plain) ??
      naming.map((pattern) => pattern.exec(plain)).find(Boolean);
    const other = cue ?? listed.exec(plain) ?? bare.exec(plain);
    const loose = !cue && !!other;
    const direct = loose && !/:\s*$/.test(other![0]);
    if (other) {
      const start = other.index + other[0].length;
      let span = until(start, cue ? nameBoundary : bareBoundary);
      const inside = span && placeInside(span);
      const second = span && inside && elsewhere(span);
      const seasonal = span && inside &&
        /^(?:iarna|vara|toamna|primavara|vacanta|weekend|craciun|paste)\s*$/
          .test(fold(message.slice(span.start, inside.at)));
      const torn = !!inside &&
        (seasonal ? !second : inside.sure ? !!second : !second);
      if (span && inside?.sure && !torn && !seasonal) {
        span = tidy(span.start, inside.at);
      }
      if (span) {
        const value = fold(shown(span));
        const next = plain.slice(span.end);
        const crowd = new RegExp(`\\s+pentru\\s+${people}\\b.*$`).exec(value);
        const cut = /^\s*[¤§]/.test(next) && !about ||
          /\d$/.test(value) && /^\s+(?:la|pe|cu)\s+\d/.test(next) ||
          /^\s+\d/.test(next) && !units.test(next) ||
          /\bde$/.test(value) ||
          /^\s*(?:nu|fara|nici|sau|ori)\b/.test(next);
        const lead = crowd ? value.slice(0, crowd.index) : value;
        const alone = crowd && !/\s/.test(lead) &&
          !new RegExp(`\\b${sport}\\b`).test(lead);
        if (
          torn || cut || !alone && loosely(span) ||
          isTown(value.split(" ").at(-1)!) ||
          spoken.test(value) || muddled.test(value) ||
          crowd && /\s/.test(lead) ||
          crowd && new RegExp(`\\b${sport}\\b`).test(lead) &&
            /^\s+(?:de\s+|intre\s+|peste\s+)?\d/.test(next) ||
          value.search(rejected) >= 0 ||
          either.test(value) ||
          new RegExp(`^${day}\\b`).test(value) ||
          generic.test(value) && (loose || value.startsWith("de ")) ||
          vague(span) ||
          loose && new RegExp(`\\s${people}$`).test(value) ||
          loose && (
              value.split(/\s/).some(isTown) || isTown(value) ||
              new RegExp(`^${sport}\\b`).test(value) &&
                !(capital(span) &&
                  /(?:ul|ea|tabăra)$/i.test(
                    message.slice(
                      other.index,
                      other.index + (other[1] ?? "").length,
                    ),
                  )) ||
              direct && other[1] === "grupa" &&
                /\b(?:curs|tabar|activit)/.test(next) ||
              crowd || new RegExp(`\\bde\\s+${sport}\\b`).test(value) ||
              /\s(?:la|in|pe|din|cu)\s/.test(value) && !capital(span) ||
              direct && /\s(?:din|cu)\s/.test(value) ||
              small && direct && !/(?:ul|ea)$/.test(other[1] ?? "")
            )
        ) doubtful = true;
        else if (alone) {
          name = { start: span.start, end: span.start + lead.length };
        } else name = span;
        if (name) {
          const tail = new RegExp(
            `\\s+(?:la|in|pe)\\s+[a-z]+$`,
          ).exec(fold(shown(name)));
          const other = plain.slice(name.end);
          if (
            tail && small &&
            !new RegExp(`(?:\\b(?:la|in|pe|locatia)\\s+|\\b${venue}\\s)`).test(
              other,
            )
          ) name = undefined;
          doubtful ||= !name;
        }
        if (torn || name || !fold(shown(span)).split(/\s/).some(isTown)) {
          hide(span, "§");
        }
      }
    }
  }
  if (name && fold(shown(name)).length < 2) name = undefined;
  if (name) hide(name, "§");
  if (either.test(plain)) return name && !doubtful ? { name } : {};
  plain = plain.replace(rejected, (clause) => "¤".repeat(clause.length));

  const opening = new RegExp(
    `^([a-z]+(?:\\s+[a-z]+)*?\\s+(?:la|in|pe)\\s[^,.;:!?¤§]*),\\s*(?:un\\s+|o\\s+)?${offer}\\b`,
  ).exec(plain);
  if (opening && !name) hide({ start: 0, end: opening[1].length }, "§");
  const stated = statedAt();
  const sure = stated &&
    !/^\w*\s*\d/.test(plain.slice(stated.index + stated[0].length)) &&
    place(stated.index + stated[0].length, true);
  if (sure) return { ...(name ? { name } : {}), location: sure };
  const places = placesNow();
  if (!places.length && !unclear) {
    for (const match of plain.matchAll(/[a-z]+(?:\s[a-z]+)?/g)) {
      for (const value of [match[0], ...match[0].split(" ")]) {
        const start = match.index + match[0].indexOf(value);
        if (
          isTown(value) &&
          !/\b(?:de|din|de la|spre|dinspre)\s+$/.test(plain.slice(0, start))
        ) places.push({ start, end: start + value.length });
      }
    }
  }
  const values = new Set(places.map((span) => fold(shown(span))));
  return {
    ...(name ? { name } : {}),
    ...(values.size === 1 ? { location: places[0] } : {}),
  };
}

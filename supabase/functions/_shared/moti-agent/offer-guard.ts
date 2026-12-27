import { openWords, outgoing } from "./outgoing.ts";
import { possibleName } from "./request/names.ts";
import { addresses } from "./request/neutral.ts";
import { blanked, described, fold, titled } from "./request/text.ts";

export type StopReason = "person" | "name" | "pasted";
export type GuardContext = { known?: readonly string[] };

const list = (words: string) => new Set(words.split(/\s+/).filter(Boolean));

const subject =
  /^(copilul\w*|copila|copilei|copilas\w*|fiul\w*|fiica|fiicei|baiat\w*|fetit\w*|fata|fetei|elev(?:ul|ului|a|ei|ii|ilor)|parintel\w*|parintii|parintilor|mama|mamei|tata|tatal|tatalui|bunic\w*|nepot(?!ri)\w*|nepoat\w*|verisoar\w*|verisor\w*|varul|cumnat\w*|familia|familiei|sotul|sotia|sotului|sotiei|fratel\w*|sora|surioar\w*|sportiv(?:ul|ului|ei)|client(?:ul|ului|a|ei)|domnul|doamna|cineva|prenume\w*|el|ea)$/;
const condition =
  /^(astm\w*|alergi(?:a|e|i|ei|ile|c|ca|ci|ce)|diabet\w*|boala|boli|bolii|bolnav\w*|medic(?:ul|ului|al|ala|i|ament\w*)?|doctor\w*|febra|febril\w*|temperatura|operat[ai]?|operatie|operatia|accident\w*|handicap\w*|dizabil\w*|autis\w*|sindrom\w*|surd(?:a|e|ei|ul|ului|ele|elor|itate\w*)?|surzi(?:i|lor)?|hipoacuz\w*|nevazato\w*|orb(?:ul|ului|i|ii|ilor)?|oarb[ae]|celiac\w*|cancer\w*|hiperactiv\w*|scolioz\w*|adhd|epilep\w*|insulin\w*|tratament\w*|spital\w*|ranit\w*|durere\w*|dureri|doare|fractur\w*|gravid\w*|anxiet\w*|depres\w*|terapi\w*|logoped\w*|psiholog\w*|kinetoterap\w*|rotile|rulant|rom(?:i|ii|ilor)|rrom\w*|tigan\w*|raceal\w*|racit\w*|virus\w*|varice|gripa|gripat\w*|slabit\w*|ingrasat\w*|trist[aei]?|suparat\w*|obosit\w*|lesin\w*|ameti\w*|vomit\w*|vomat)$/;
const age = /^(ani|anisori|varst\w*|nascut\w*)$/;
const contact =
  /^(telefon\w*|suna|sunati|sunam|sunat|apel\w*|mail\w*|email\w*|whatsapp|mesaj\w*|contact\w*|arond|facebook|instagram|www|http|https|locui\w*|domicili\w*)$/;
const secret = /^(cod|codul|codului|coduri|pin|parol\w*|cnp|iban|buletin\w*)$/;
const money =
  /^(dator\w*|restant\w*|restanta|salari\w*|credit\w*|imprumut\w*|sarac\w*|somaj\w*|venitul|venituri\w*|neplatit\w*)$/;
const debts =
  /\b(?:i|mi)\s+s-?a\s+facut\s+rau\b|\b(?:a|au|am|ai)\s+(?:mai\s+)?platit\b|\bnu[\s-]+(?:ne|imi|isi|iti|va|si|mi|ti)\s+permi\w*|\bnu\s+(?:mai\s+|pot\s+sa\s+|poate\s+sa\s+)?plat(?:easca|este|esc|im)\b|\bnevoi\s+speciale\b/;
const address =
  /(?<!\b(?:la|in|pe|locatia|locatie|adresa|locatia e|locatia este|locatia noua e|locatia noua este|adresa e|adresa este|adresa noua e|adresa noua este|adresa cursului e|adresa cursului este|pentru)\s*:?\s*)\bstrada\s[^,.;]*\d|\b(?:stau|stam|sta)\s+(?:pe|in|la)\s+(?:strada|str|bulevard\w*|bd|calea|aleea|piata|soseaua|splaiul)\b|\bap(?:artament\w*|\.)?\s*\d|\bpunct\s+(?:ro|com)\b|[^\s@]@[^\s@]/;
const predicates = list(
  "pot putem are au vine veni venit poate merge vrea sta stie lipseste lipsit plange",
);
const ownSubjects = list(
  "cursul tabara grupa activitatea sedinta antrenamentul programul oferta sala concursul",
);
const people = list(
  "copii copiii elevi parinti participanti participantii persoane sportivi clienti incepatori avansati juniori seniori adulti",
);
const seasons =
  /^(vara|iarna|toamna|primavara|vacanta|sezonul|bine|perfect|ok)$/;
const attached = list("la de din in pe cu");
const afterPe = list(
  `la ora zi sedinta saptamana an loc o un doua cea cel cele cei
  toate luni marti miercuri joi vineri sambata duminica site data perioada
  lunea martea miercurea joia vinerea`,
);
const clitic =
  /[a-z]-(?:l|o|i|le)\b[^,.;!?]*$|\b(?:il|ii|o)\s+(?:mut|pun|trec|adaug|scot|las)\w*\b[^,.;!?]*$/;
const moving =
  /\b(?:pune|adauga|scoate|muta|inscrie|trece|invita|sterge|baga|lasa|primeste|accepta)\s+(?:si\s+)?$/;
const monthly =
  /^luna\s+(?:viitoare|asta|aceasta|urmatoare|ianuarie|februarie|martie|aprilie|mai|iunie|iulie|august|septembrie|octombrie|noiembrie|decembrie)\b/;
const venue =
  /\b(?:sala|sali|salii|bazin\w*|teren\w*|stadion\w*|aren[ae]\w*|baza|complex\w*|club\w*|parc\w*|strada|scoala|liceul|colegiul|palatul|casa|centrul|hotel\w*|pensiunea|cabana|piata|bulevardul|lacul|locati\w*)\b[^,.;!?]{0,40}$/;
const offerName =
  /\b(?:curs\w*|taber\w*|tabara|grup\w*|activitat\w*|sedint\w*|antrenament\w*|concurs\w*|traseu\w*|categori\w*)\s+(?:nou\w*\s+)?(?::\s*)?["„“«]?$/;
const inside =
  /\b(?:la|din|in|pe)\s+(?:curs|tabara|grupa|activitate|sedinta|antrenament|concurs)\s+$/;
const holidays =
  /^(?:craciun|paste|rusalii|halloween|revelion|vacanta|centenar|timisoara)/;
const staying =
  /^(?:\d+|cursul|cursurile|tabara|grupa|activitatea|sedinta|antrenamentul|programul|oferta|sala|concursul|pret\w*|tarif\w*|avansul|ora|orele|locul|locuri\w*|locatia|ziua|capacitatea|numele|titlul|descrierea|tot|totul|restul|rest|sa|si|cum|ce|lei|asa|dar|nu|luni|marti|miercuri|joi|vineri|sambata|duminica)$/;
const offered =
  /\b(?:cursul\w*|cursurile|tabara|taberele|grupa|grupele|activitatea|sedinta|antrenamentul|programul|oferta|sala|concursul|pret\w*|tarif\w*|avans\w*|ora|orele|loc\w*|ziua|capacitat\w*|numele|titlul|descrierea|durata|data|perioada)\b/;
const values = /^(?:loc|locuri\w*|pret\w*|tarif\w*|avans\w*|capacitat\w*)$/;

function aboutPerson(text: string, shown: string) {
  const found = [...text.matchAll(/[a-z\d]+/g)];
  const words = found.map((m) => m[0]);
  if (debts.test(text) || address.test(text)) return true;
  const first =
    /^\s*(?:nu\s+)?(?:a|au|are|e|este|era)\s+(?:mai\s+|foarte\s+)*\[t\]/;
  const clauses = shown.split(/[,.;!?]|\bdar\b/);
  if (
    clauses.some((clause, i) =>
      first.test(clause) && !offered.test(clauses.slice(0, i + 1).join(" "))
    )
  ) return true;
  return words.some((word, i) => {
    const previous = words[i - 1] ?? "", next = words[i + 1] ?? "";
    if (subject.test(word)) {
      return !(word === "fata" && /^(?:in|din)$/.test(previous));
    }
    if (
      condition.test(word) || age.test(word) || contact.test(word) ||
      secret.test(word) || money.test(word)
    ) return true;
    if (/^copil$/.test(word)) {
      return !/^(?:de|pe|per|fiecare|un|orice)$/.test(previous);
    }
    if (word === "numarul") {
      return /^(?:meu|lui|ei|tau|nostru|\d{3,})$/.test(next);
    }
    if (
      /^raman[e]?$/.test(word) && i > 0 && !staying.test(previous) &&
      !/^\d/.test(next)
    ) {
      return true;
    }
    if (word === "bani") {
      return !(/^(?:\d+|multi|putini)$/.test(previous) ||
        previous === "de" && /^\d+$/.test(words[i - 2] ?? ""));
    }
    if (word === "lui") {
      return !/^(?:curs|antrenament|program)/.test(next);
    }
    if (word === "pe") {
      const before = text.slice(0, found[i].index);
      const after = text.slice(found[i].index + 2).trimStart();
      if (!next || /^\d/.test(next) || afterPe.has(next)) return false;
      if (monthly.test(after)) return false;
      const at = found[i + 1].index;
      if (addresses(text).some((p) => p.start === at)) return false;
      return clitic.test(before) ||
        moving.test(before) && (!openWords.has(next) || next === "luna");
    }
    const denied = previous === "nu" || words[i - 2] === "nu";
    if (denied && /^(?:vin|venim|veniti)$/.test(word)) return true;
    if (denied && /^ajung/.test(word) && !/^(?:\d|loc)/.test(next)) {
      return true;
    }
    if (!predicates.has(word)) return false;
    const from = Math.max(0, i - 3);
    const near = words.slice(from, i);
    if (
      (word === "pot" || word === "putem") && !denied ||
      word === "poate" && previous === "se" ||
      /^(?:are|au)$/.test(word) && !denied && /^\d/.test(next) &&
        /^(?:de|loc|locuri|lei|ron|participanti|zile|sedinte)$/
          .test(words[i + 2] ?? "") ||
      /^(?:are|au)$/.test(word) && !denied &&
        (near.some((w) => values.test(w)) &&
            (!next || ownSubjects.has(next) ||
              /^(?:acum|la|in|liber\w*)$/.test(next)) ||
          values.test(next) && words.slice(0, i).every((w) => w === "mai")) ||
      word === "au" &&
        (previous === "s" ||
          /^(?:mai )?(?:ramas|fost)\b/.test(
            next + " " + (words[i + 2] ?? ""),
          )) ||
      word === "merge" &&
        near.some((w, j) =>
          offered.test(w) && !attached.has(words[from + j - 1])
        ) ||
      word === "vrea" && /^(?:as|am)$/.test(previous) ||
      word === "merge" && !denied && openWords.has(previous || "si") ||
      word === "vine" && !denied && seasons.test(next) ||
      ownSubjects.has(next) && previous !== "nu"
    ) return false;
    if (
      !denied &&
      [...near, ...words.slice(i + 1, i + 4)].some((w) => people.has(w)) &&
      near.every((w) => openWords.has(w) || people.has(w) || /^\d+$/.test(w))
    ) return false;
    return !near.some((w, j) =>
      ownSubjects.has(w) && !attached.has(words[from + j - 1])
    );
  });
}

function namesPerson(message: string, known: readonly string[]) {
  const shouting = !/\p{Ll}/u.test(message);
  const local = [titled(message), described(message)];
  const places = addresses(message);
  return outgoing(message, true).marks.some(({ text, start }) => {
    if (local.some((s) => s && start >= s.start && start < s.end)) return false;
    if (
      places.some((p) => start >= p.start && start + text.length <= p.end) ||
      /^(?:tabara|cursul|grupa|activitatea)[\s\d]*$/.test(fold(text))
    ) return false;
    const plain = fold(text), before = fold(message.slice(0, start));
    if (known.some((k) => fold(k) === plain)) return false;
    const personal = /\b(?:pentru|cu|pe|lui|impreuna cu)\s+$/.test(before);
    if (
      personal && !shouting && /^\p{Lu}/u.test(text) && !holidays.test(plain)
    ) return true;
    const words = plain.match(/[a-z]+/g) ?? [];
    const wanted = /\bsa\s+$/.test(before) && /^\p{Ll}/u.test(text);
    if (!words.slice(wanted ? 1 : 0).some(possibleName)) return false;
    if (personal) return true;
    const place = venue.exec(before);
    if (place && !/\b(?:cu|pentru)\b/.test(place[0])) return false;
    if (
      /^(?:sala|baza|liceul|scoala|stadionul|palatul|casa|clubul|arena|bazinul|piata|parcul|complexul|colegiul|strada|terenul)\b/
        .test(plain)
    ) {
      return false;
    }
    return !offerName.test(before) || inside.test(before);
  });
}

export const pastedText = (message: string) =>
  /[\r\n]/.test(message.trim()) || message.length > 400 ||
  (message.match(/[.!?]+(?:\s|$)/g)?.length ?? 0) > 3 ||
  /["„”“«»][^"„”“«»]*(?:\s+[^\s"„”“«»]+){3,}["„”“«»]/u.test(message);

export function stopReason(
  message: string,
  { known = [] }: GuardContext = {},
): StopReason | undefined {
  const text = blanked(message);
  const title = fold(titled(message)?.value ?? "").match(/[a-z\d]+/g) ?? [];
  const body = text.replace(/¤+/g, " ");
  const shown = fold(outgoing(message, true).text).replace(/\[t\d+\]/g, "[t]");
  if (
    aboutPerson(text, shown) ||
    title.some((w) =>
      w === "lui" || subject.test(w) || condition.test(w) ||
      contact.test(w) || secret.test(w) || money.test(w)
    )
  ) return "person";
  if (namesPerson(message, known)) return "name";
  if (
    pastedText(body) ||
    /\b(?:feedback|recenzi|parer|review|anunt)/.test(text)
  ) return "pasted";
}

const personal =
  "Mesajul pare să conțină date personale, așa că nu l-am folosit. Scoate numele, contactele și datele de sănătate sau deschide formularul gol.";
export const stopReply: Record<StopReason, string> = {
  person: personal,
  name: personal,
  pasted: "Mesajul e prea lung sau pare copiat. Scrie pe scurt ce ofertă vrei.",
};

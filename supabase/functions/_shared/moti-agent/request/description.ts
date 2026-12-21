import { looksSensitive } from "../../moti/privacy.ts";
import { possibleName } from "./names.ts";
import { fold } from "./text.ts";

const command =
  /(?:^|[.!?\n]\s*)(?:si\s+)?(?:pune|schimba|modifica|muta|seteaza|creste|scade|adauga)\b[^.!?\n]*\d/;
const personal =
  /\b(?:telefon\w*|sunati|whatsapp|astm\w*|alergi\w*|diabet\w*|autis\w*|sindrom\w*|surd(?:a|e|ei|ul|ului|ele|elor|itate\w*)?|surzi(?:i|lor)?|hipoacuz\w*|nevazato\w*|orb(?:ul|ului|i|ii|ilor)?|oarb[ae]|celiac\w*|cancer\w*|hiperactiv\w*|scolioz\w*|bolnav\w*|boala|dizabil\w*|zero\s+sapte|arond)\b|@|\d{6,}/;

export const publicNote =
  "Titlul și descrierea sunt publice. Nu scrie numele copiilor sau date despre sănătate.";

export function descriptionNote(value: string): string[] {
  const text = fold(value);
  const named = text.match(/[a-z]+/g)?.some(possibleName);
  return [
    ...(command.test(text)
      ? [
        "Tot textul a intrat în descriere. Dacă voiai și altă schimbare, pune descrierea între ghilimele.",
      ]
      : []),
    ...(named || personal.test(text) || looksSensitive(value)
      ? [
        "Descrierea este publică. Verifică dacă vrei să apară numele sau datele scrise în ea.",
      ]
      : []),
  ];
}

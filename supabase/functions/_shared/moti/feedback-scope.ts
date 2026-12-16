const ABOUT_OFFERS =
  /\b(parint\w*|famili\w*|tab[ae]r\w*|curs\w*|ofert\w*|activitat\w*|primit\w*|primesc|ascun\w*|afis\w*|noi)\b/;
const ELSEWHERE =
  /\b(aplicati\w*|app|motion|cont|contul|contului|stripe|echip\w*|las|lasa|lase|scriu|scrie|dau|trimit|ofer)\b/;

function plain(text: string): string {
  return text
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

export function isFeedbackGuide(id: string): boolean {
  return id.endsWith(".feedback");
}

export function asksAboutOfferFeedback(question: string): boolean {
  const q = plain(question);
  return ABOUT_OFFERS.test(q) && !ELSEWHERE.test(q);
}

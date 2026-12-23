const ABOUT_OFFERS =
  /\b(parint\w*|famili\w*|tab[ae]r\w*|curs\w*|ofert\w*|activitat\w*|primit\w*|primesc|ascun\w*|afis\w*|noi)\b/;
const ACCOUNT = /\b(aplicati\w*|cont|contul|contului|stripe|echip\w*)\b/;
const GIVE = /\b(las|lasa|lase|scriu|scrie|dau|trimit|ofer)\b/;
const PARENTS = /\b(parintii|parintilor|familiile|familiilor)\b/;

function plain(text: string): string {
  return text
    .toLowerCase()
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

export function isFeedbackGuide(id: string): boolean {
  return id.endsWith(".feedback");
}

export function asksAboutOfferFeedback(question: string): boolean {
  const q = plain(question);
  return ABOUT_OFFERS.test(q) && !ACCOUNT.test(q) &&
    (!GIVE.test(q) || PARENTS.test(q));
}

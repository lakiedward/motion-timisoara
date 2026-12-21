import { fold } from "./request/text.ts";
import type { OfferConfirmAction, OfferPhase } from "./chat-draft.ts";

const QUESTION_START_RE =
  /^(?:cum|unde|cand|ce|de ce|cat|care|pot|se poate|imi explici|arata-mi|vreau sa stiu|ajutor|explica)\b/;
const APP_HELP_RE =
  /^(?:vreau|as vrea)\s+sa\s+(?:modific|sterg|editez|anulez|public|gasesc|vad)\b/;
const OFFER_START_RE =
  /^(?:te rog[, ]+)?(?:cree\w*|adauga|vreau|as vrea|fa|fac|organizez|porneste|deschide)\b.*\b(?:curs\w*|activitat\w*|tabar\w*|oferta|atelier)\b|^(?:curs|activitate|tabara)\b/;

const CANCEL_RE =
  /^\W*(?:(?:gata|ok|bine|mai\s+bine|te\s+rog|nu|de\s+fapt|stai)\W+)*(?:renunt\w*|las-o(?:\s+balta)?|lasa\s+(?:asa|balta)|nu\s+mai\s+vreau|nu\s+(?:o|il|l)\s+mai\s+(?:salva|crea|publica)|nu\s+mai\s+(?:salva|crea|publica)|sterge\s+ciorna|opreste|anul(?:eaza|ez|am)(?:-l|-o)?)(?:\W+(?:la|tot|toate|nimic|renunt\w*|gata|nu|o|l|il|oferta\s+asta|oferta|asta|aceasta|acest|curs|cursul|tabara|activitatea|activitate|grupa|ciorna|sa|fac|facem|adaug|balta|asa|acum|azi|momentan|te|rog|multumesc|mersi|mai|bine))*\W*$/;
const KEEP_GOING_RE =
  /\bnu\s+(?:mai\s+)?(?:anul|renun)|\bnu[- ](?:mi |o |l )?anul|\b(?:dar|insa|schimb\w*|modific\w*|mut\w*)\b/;

const VAGUE_CONFIRM_RE =
  /^\W*(?:ok|okay|da|sigur|bine|perfect|super|gata|agree|yep|yes|corect|in regula|e bine|totul e ok|merge|asa)\W*$/;
const SIMPLE_NEGATION_RE =
  /^\W*(?:nu|nu\s+(?:crea|publica|salva|asa|inca|vreau|acum|o\s+crea|il\s+crea|o\s+publica|o\s+salva|il\s+salva)|stai(?:\s+sa\s+mai\s+verific)?)\W*$/;

const CONFIRM_BLOCKERS_RE =
  /[?\d]|\b(?:nu|fara|nici|niciodata|inca|stai|dar|insa|totusi|daca|doar|numai|poate|probabil|inainte|dupa|apoi|schimb\w*|modific\w*|mut\w*|corect\w*|adaug\w*|pun\w*|scot\w*|sterg\w*|anul\w*|renunt\w*|stop|lasa|alta|alt|altceva|mai\s+bine|lei|ron|locuri)\b/;
const PUBLISH_WORD_RE = /\bpublic(?:a|am|area|i|-o|o)\b|\bse\s+publice\b/;
const DRAFT_CONFIRM_RE =
  /^\W*(?:(?:da|ok|bine|hai|perfect|gata|te rog|sunt de acord|confirm(?:a)?|e bine|totul e ok|poti sa)\W+)*(?:creeaz(?:a|a?[- ](?:l|o))|creez|creem|salveaz(?:a|a?[- ](?:l|o))|salvez|fa[- ](?:l|o)|o\s+creezi|il\s+creezi|o\s+salvezi|il\s+salvezi|creezi|salvezi|crearea)(?:\W+(?:ciorna|oferta|cursul|curs|activitatea|activitate|acum|te|rog|multumesc|mersi|inactiv[a]?|ca\s+ciorna|l|o))*\W*$/;
const PUBLISH_CONFIRM_RE =
  /^\W*(?:(?:da|ok|bine|hai|perfect|gata|te rog|sunt de acord|confirm(?:a)?|e bine|totul e ok|poti sa|creeaz(?:a|a?[- ](?:l|o))|salveaz(?:a|a?[- ](?:l|o))|si)\W+)*(?:public(?:a|a?[- ](?:o|l)|area|i)|o\s+publici|il\s+publici|se\s+publice)(?:\W+(?:tabara|oferta|acum|imediat|te|rog|multumesc|mersi|o|l))*\W*$/;

const CREATE_VERB_RE =
  /\b(?:creeaz\w*|creez\w*|creem|crearea|salveaz\w*|salvez\w*|fa[- ](?:l|o)|o\s+creezi|il\s+creezi|o\s+salvezi|il\s+salvezi)\b/;

export type ConfirmDecision =
  | { ok: true; action: OfferConfirmAction }
  | {
    ok: false;
    reason?:
      | "not_ready"
      | "no_photo"
      | "needs_publish"
      | "is_draft"
      | "ambiguous"
      | "negated";
  };

export function confirmReplyFor(
  reason: Exclude<ConfirmDecision, { ok: true }>["reason"],
): string {
  switch (reason) {
    case "not_ready":
      return "Am nevoie de un rezumat complet înainte să creez oferta.";
    case "no_photo":
      return "Adaugă mai întâi poza de copertă pentru tabără înainte de a publica.";
    case "needs_publish":
      return "Tabăra devine publică imediat după salvare. Scrie explicit „Creează și publică” sau „Publică tabăra” dacă ești de acord.";
    case "is_draft":
      return "Cursurile și activitățile se salvează ca ciornă inactivă, nu se publică direct. Scrie „Creează” sau „Salvează” dacă vrei să creez ciorna.";
    case "negated":
      return "Nu am creat oferta. Scrie ce vrei să modifici sau „Anulează”.";
    default:
      return "Confirmă explicit dacă vrei să continui: „Creează” pentru ciornă sau „Creează și publică” pentru tabără.";
  }
}

export function isStrictCancel(message: string): boolean {
  const plain = fold(message);
  if (message.includes("?") || KEEP_GOING_RE.test(plain)) return false;
  return CANCEL_RE.test(plain);
}

export function isStrictConfirm(
  message: string,
  phase: OfferPhase,
  hasPhoto?: boolean,
): ConfirmDecision {
  const plain = fold(message);
  if (SIMPLE_NEGATION_RE.test(plain)) return { ok: false, reason: "negated" };
  if (VAGUE_CONFIRM_RE.test(plain)) {
    return {
      ok: false,
      reason: phase === "ready_camp" ? "needs_publish" : "ambiguous",
    };
  }
  if (CONFIRM_BLOCKERS_RE.test(plain)) return { ok: false };
  const mentionsPublish = PUBLISH_WORD_RE.test(plain);
  const looksDraftConfirm = DRAFT_CONFIRM_RE.test(plain);
  const looksPublishConfirm = PUBLISH_CONFIRM_RE.test(plain) && mentionsPublish;
  if (!looksDraftConfirm && !looksPublishConfirm) return { ok: false };
  if (phase === "collecting") return { ok: false, reason: "not_ready" };
  if (phase === "ready_camp") {
    if (!mentionsPublish || !looksPublishConfirm) {
      return { ok: false, reason: "needs_publish" };
    }
    if (hasPhoto === false) return { ok: false, reason: "no_photo" };
    return { ok: true, action: "publish" };
  }
  if (mentionsPublish) return { ok: false, reason: "is_draft" };
  return { ok: true, action: "create" };
}

export function isAmbiguousConfirmWord(message: string): boolean {
  const plain = fold(message);
  return VAGUE_CONFIRM_RE.test(plain) || SIMPLE_NEGATION_RE.test(plain);
}

const CONFIRM_OR_CANCEL_QUESTION_RE =
  /^\W*(?:(?:da|ok|pot|sa|o|il|l|si|te\s+rog|vrei|mai)\W+)*(?:creeaz\w*|creez\w*|creem|salveaz\w*|salvez\w*|public\w*|anul\w*|renunt\w*)(?:\W+(?:si|public\w*|tabara|ciorna|curs\w*|activitat\w*|oferta|l|o|acum))*\W*\?\W*$/;

export function isConfirmOrCancelQuestion(message: string): boolean {
  return CONFIRM_OR_CANCEL_QUESTION_RE.test(fold(message));
}

export function isHelpQuestion(
  message: string,
  editing: boolean,
  hasExtractedFields: boolean,
): boolean {
  const plain = fold(message);
  if (isConfirmOrCancelQuestion(message)) return false;
  if (QUESTION_START_RE.test(plain) || APP_HELP_RE.test(plain)) return true;
  if (plain.endsWith("?") && !hasExtractedFields) return true;
  if (editing || hasExtractedFields) return false;
  return false;
}

export function looksLikeOfferStart(message: string): boolean {
  return OFFER_START_RE.test(fold(message));
}

export function allowModelCancel(message: string): boolean {
  const plain = fold(message);
  if (message.includes("?") || KEEP_GOING_RE.test(plain)) return false;
  return /\b(?:renunt\w*|anul\w*|stop|las-o|lasa\s+(?:asa|balta)|nu\s+mai\s+vreau|sterge\s+ciorna|opreste)\b/
    .test(plain);
}

export function allowModelConfirm(
  message: string,
  phase: OfferPhase,
  hasPhoto: boolean | undefined,
  modelAction: unknown,
): ConfirmDecision {
  const plain = fold(message);
  if (phase === "collecting") return { ok: false, reason: "not_ready" };
  if (CONFIRM_BLOCKERS_RE.test(plain)) return { ok: false, reason: "ambiguous" };
  if (phase === "ready_camp") {
    if (modelAction !== "publish" || !PUBLISH_WORD_RE.test(plain)) {
      return { ok: false, reason: "needs_publish" };
    }
    if (hasPhoto === false) return { ok: false, reason: "no_photo" };
    return { ok: true, action: "publish" };
  }
  if (PUBLISH_WORD_RE.test(plain) || modelAction === "publish") {
    return { ok: false, reason: "is_draft" };
  }
  if (modelAction !== "create" || !CREATE_VERB_RE.test(plain)) {
    return { ok: false, reason: "ambiguous" };
  }
  return { ok: true, action: "create" };
}

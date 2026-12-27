import {
  type ChatOfferAnswer,
  type ChatOfferDraft,
  type OfferKind,
  type OfferPhase,
} from "../_shared/moti-agent/chat-draft.ts";
import {
  checkAmbiguousNumbers,
  checkChatSafety,
  extractAgeRanges,
  extractCoach,
  extractLocalChatFields,
  splitProse,
} from "../_shared/moti-agent/chat-extract.ts";
import {
  allowModelCancel,
  allowModelConfirm,
  confirmReplyFor,
  isAmbiguousConfirmWord,
  isConfirmOrCancelQuestion,
  isHelpQuestion,
  isStrictCancel,
  isStrictConfirm,
  looksLikeOfferStart,
} from "../_shared/moti-agent/chat-intents.ts";
import {
  buildLunaChatRequest,
  CHAT_MAX_REQUEST_BYTES,
  type ChatSend,
  parseModelChatAnswer,
} from "../_shared/moti-agent/luna-chat.ts";
import { outgoing } from "../_shared/moti-agent/outgoing.ts";
import { descriptionNote } from "../_shared/moti-agent/request/description.ts";
import { isCommon } from "../_shared/moti-agent/request/parts.ts";
import { requestBytes } from "../moti-guide/model.ts";

const FIELD_LABELS: Record<Exclude<keyof ChatOfferDraft, "kind">, string> = {
  name: "titlul",
  location: "locația",
  sport: "sportul",
  coach: "antrenorul",
  description: "descrierea",
  rules: "regulamentul",
  capacity: "locurile",
  price: "prețul",
  adultPrice: "prețul pentru adulți",
  ageFrom: "vârsta minimă",
  ageTo: "vârsta maximă",
  startDate: "data de început",
  endDate: "data de sfârșit",
  weekday: "ziua",
  startTime: "ora de început",
  endTime: "ora de sfârșit",
};

const CAMP_ONLY_KEYS = ["rules", "adultPrice", "ageFrom", "ageTo"] as const;
const NON_CAMP_ONLY_KEYS = ["startTime", "endTime", "weekday"] as const;
const UNREAD_REPLY =
  "Nu am înțeles modificarea. Scrie câmpul și valoarea, de exemplu „12 locuri” sau „50 lei”.";
const COACH_FORMAT_REPLY =
  "Scrie numele antrenorului din club în formatul „Antrenor: Nume”.";

function buildUpdatedNote(
  next: ChatOfferDraft,
  prev?: ChatOfferDraft,
): string {
  const changed = (
    Object.keys(FIELD_LABELS) as Exclude<keyof ChatOfferDraft, "kind">[]
  ).filter((key) => next[key] !== undefined && next[key] !== prev?.[key]);
  const parts: string[] = [];
  if (next.kind && next.kind !== prev?.kind) parts.push("tipul ofertei");
  for (const key of changed) parts.push(FIELD_LABELS[key]);
  const base = parts.length === 0
    ? "Am păstrat detaliile curente."
    : parts.length === 1
    ? `Am actualizat: ${parts[0]}.`
    : `Am actualizat: ${parts.slice(0, -1).join(", ")} și ${parts.at(-1)}.`;
  const descNotes = next.description && next.description !== prev?.description
    ? descriptionNote(next.description)
    : [];
  return [base, ...descNotes].join(" ");
}

function validateCompatibility(
  kind: OfferKind | undefined,
  merged: ChatOfferDraft,
  updatedKeys: Set<string>,
  role: "CLUB" | "COACH",
): string | null {
  if (updatedKeys.has("coach") && role !== "CLUB") {
    return "Antrenorul se alege doar din contul de club.";
  }
  if (kind && kind !== "camp") {
    if (CAMP_ONLY_KEYS.some((k) => updatedKeys.has(k))) {
      return "Regulamentul și prețurile pe vârste sunt disponibile doar pentru tabără.";
    }
  }
  if (kind === "camp") {
    if (NON_CAMP_ONLY_KEYS.some((k) => updatedKeys.has(k))) {
      return "Pentru tabără scrie datele de început și sfârșit, fără ore sau zi săptămânală.";
    }
  }
  if (kind === "course") {
    if (updatedKeys.has("startDate") || updatedKeys.has("endDate")) {
      return "Pentru curs pot seta doar o zi săptămânală și orele. Scrie ziua, fără date de calendar.";
    }
  }
  if (kind === "activity" && updatedKeys.has("weekday") && !merged.startDate) {
    return "Activitatea are o singură dată. Scrie data exactă, de exemplu 21.08.2030.";
  }
  if (
    merged.ageFrom !== undefined && merged.ageTo !== undefined &&
    merged.ageFrom > merged.ageTo
  ) return "Vârsta minimă trebuie să fie cel mult egală cu vârsta maximă.";
  if (
    merged.startDate !== undefined && merged.endDate !== undefined &&
    merged.endDate < merged.startDate
  ) return "Data de sfârșit nu poate fi înaintea datei de început.";
  if (
    merged.startTime !== undefined && merged.endTime !== undefined &&
    merged.endTime <= merged.startTime
  ) return "Ora de sfârșit trebuie să fie după ora de început.";
  return null;
}

function hasAnyField(draft: ChatOfferDraft): boolean {
  return Object.values(draft).some((v) => v !== undefined);
}

export async function prepareChatOffer(
  rawSource: string,
  role: "CLUB" | "COACH",
  phase: OfferPhase,
  given: ChatOfferDraft | undefined,
  hasPhoto: boolean | undefined,
  send: ChatSend | null,
): Promise<ChatOfferAnswer> {
  const previous = given && Object.keys(given).length ? given : undefined;
  const shown = previous ? { draft: previous } : {};
  const split = splitProse(rawSource);
  if (split.issue) {
    return { status: "clarify", ...shown, reply: split.issue };
  }
  const coachRes = extractCoach(split.structured);
  const ageRes = extractAgeRanges(coachRes.cleaned);
  const unsafe = checkChatSafety(rawSource, ageRes.cleaned, split.prose);
  if (unsafe && !ageRes.issue) {
    return { status: "stopped", ...shown, reply: unsafe };
  }
  if (ageRes.issue) {
    const safeCheck = checkChatSafety(
      rawSource,
      ageRes.cleaned.replace(/\b\d{1,2}\s*[-–—]\s*\d{1,2}\s+(?:de\s+)?ani\b/giu, ""),
      split.prose,
    );
    if (safeCheck) return { status: "stopped", ...shown, reply: safeCheck };
    return { status: "clarify", ...shown, reply: ageRes.issue };
  }

  const ambiguous = checkAmbiguousNumbers(ageRes.cleaned);
  if (ambiguous.unsupported) {
    return { status: "form", ...shown, reply: ambiguous.unsupported };
  }
  if (ambiguous.issue) {
    return { status: "clarify", ...shown, reply: ambiguous.issue };
  }

  if (!split.prose && !coachRes.coach && isConfirmOrCancelQuestion(ageRes.cleaned)) {
    const reason = phase === "ready_camp"
      ? "needs_publish"
      : phase === "collecting"
      ? "not_ready"
      : "ambiguous";
    return { status: "clarify", ...shown, reply: confirmReplyFor(reason) };
  }
  if (!split.prose && !coachRes.coach && isStrictCancel(ageRes.cleaned)) {
    return { status: "cancelled" };
  }
  if (!split.prose && !coachRes.coach) {
    const confirmed = isStrictConfirm(ageRes.cleaned, phase, hasPhoto);
    if (confirmed.ok) return { status: "confirm", action: confirmed.action };
    if (confirmed.reason) {
      return {
        status: "clarify",
        ...shown,
        reply: confirmReplyFor(confirmed.reason),
      };
    }
  }

  const local = extractLocalChatFields(
    ageRes.cleaned,
    previous,
    role,
    ageRes,
    coachRes,
    split.prose,
  );
  if (local.issue) {
    return { status: "clarify", ...shown, reply: local.issue };
  }
  const localHasUpdates = hasAnyField(local.fields);

  if (
    !split.prose && !coachRes.coach && !localHasUpdates &&
    isAmbiguousConfirmWord(ageRes.cleaned)
  ) {
    const reason = phase === "ready_camp" ? "needs_publish" : "ambiguous";
    return { status: "clarify", ...shown, reply: confirmReplyFor(reason) };
  }
  if (
    isHelpQuestion(
      ageRes.cleaned,
      !!previous || localHasUpdates,
      localHasUpdates,
    )
  ) {
    return { status: "help", ...shown };
  }

  const combined: ChatOfferDraft = { ...previous, ...local.fields };
  const effectiveKind = combined.kind;
  const maskedInput = ageRes.cleaned.trim();
  const { text: masked, marks, restore } = outgoing(maskedInput, false, true);
  const coveredTexts = [local.fields.name, local.fields.location, local.fields.sport]
    .filter((v): v is string => typeof v === "string")
    .map((v) => v.toLowerCase());
  const opaqueLeft = marks.filter((mark, i) =>
    masked.includes(`[T${i + 1}]`) && !isCommon(mark.text) &&
    !coveredTexts.some((txt) => txt.includes(mark.text.toLowerCase()))
  );
  const shouldAskModel = !!send && !!maskedInput &&
    (!effectiveKind && !looksLikeOfferStart(maskedInput) ||
      opaqueLeft.length > 0 ||
      !localHasUpdates && !split.prose && !coachRes.coach);

  let modelWantsCoach = false;
  if (shouldAskModel && send) {
    const presentFields = previous ? Object.keys(previous) : [];
    const body = buildLunaChatRequest({
      message: masked,
      phase,
      kind: effectiveKind ?? null,
      hasPhoto: hasPhoto ?? null,
      role,
      fields: presentFields,
    });
    if (requestBytes(body) <= CHAT_MAX_REQUEST_BYTES) {
      const answer = await send(body);
      const parsed = parseModelChatAnswer(answer, {
        message: maskedInput,
        masked,
        marks,
        restore,
        previous: combined,
      });
      if (parsed) {
        modelWantsCoach = parsed.wantsCoach;
        if (parsed.intent === "cancel" && !localHasUpdates) {
          if (allowModelCancel(maskedInput)) return { status: "cancelled" };
          return {
            status: "clarify",
            ...shown,
            reply: "Nu am anulat oferta. Scrie explicit „Anulează” dacă vrei să renunți.",
          };
        }
        if (parsed.intent === "help" && !localHasUpdates) {
          return { status: "help", ...shown };
        }
        if (parsed.intent === "confirm" && !localHasUpdates) {
          const check = allowModelConfirm(
            maskedInput,
            phase,
            hasPhoto,
            parsed.confirmAction,
          );
          if (check.ok) return { status: "confirm", action: check.action };
          return {
            status: "clarify",
            ...shown,
            reply: confirmReplyFor(check.reason),
          };
        }
        if (parsed.kind && !combined.kind) {
          local.fields.kind = parsed.kind;
        }
        for (
          const [key, value] of Object.entries(parsed.fields) as [
            keyof ChatOfferDraft,
            ChatOfferDraft[keyof ChatOfferDraft],
          ][]
        ) {
          if (value !== undefined && local.fields[key] === undefined) {
            (local.fields as Record<string, unknown>)[key] = value;
          }
        }
      }
    }
  }

  const updatedKeys = new Set(
    Object.keys(local.fields).filter((k) =>
      local.fields[k as keyof ChatOfferDraft] !== undefined
    ),
  );
  if (!updatedKeys.size) {
    return {
      status: "clarify",
      ...shown,
      reply: modelWantsCoach && role === "CLUB"
        ? COACH_FORMAT_REPLY
        : UNREAD_REPLY,
    };
  }
  const merged: ChatOfferDraft = { ...previous, ...local.fields };
  const incompat = validateCompatibility(merged.kind, merged, updatedKeys, role);
  if (incompat) {
    return { status: "clarify", ...shown, reply: incompat };
  }
  const note = buildUpdatedNote(merged, previous);
  return { status: "proposal", draft: merged, note };
}

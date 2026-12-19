import type { Draft, Plan } from "../_shared/moti-agent/interpreter.ts";
import {
  createStrictLunaPlan,
  type Send,
} from "../_shared/moti-agent/luna-strict.ts";
import { outgoing } from "../_shared/moti-agent/outgoing.ts";
import { descriptionNote } from "../_shared/moti-agent/request/description.ts";
import {
  asksOffer,
  formOnly,
  offerReply,
  soldText,
  soldTitle,
} from "../_shared/moti-agent/request/form.ts";
import { looksSensitive } from "../_shared/moti/privacy.ts";
import { stopReply } from "../_shared/moti-agent/offer-guard.ts";
import { stopAnswer } from "../_shared/moti-agent/request/local.ts";
import { offerRequest } from "../_shared/moti-agent/request/offer-request.ts";
import {
  blanked,
  described,
  titled,
} from "../_shared/moti-agent/request/text.ts";
import {
  mentionsAnyDay,
  weekdayNumber,
} from "../_shared/moti-agent/request/weekday.ts";

export type OfferKind = "course" | "activity" | "camp";
export type OfferDraft = {
  kind: OfferKind;
  name?: string;
  description?: string;
  location?: string;
  weekday?: number;
};
export type OfferAnswer =
  | { status: "proposal"; draft: OfferDraft; note?: string }
  | {
    status: "form" | "clarify" | "stopped";
    draft?: OfferDraft;
    reply: string;
  }
  | { status: "cancelled" };

const tools = {
  course: "save_course",
  activity: "save_activity",
  camp: "save_camp",
} as const;
const DAYS = [
  "luni",
  "marți",
  "miercuri",
  "joi",
  "vineri",
  "sâmbătă",
  "duminică",
];
const LIMITS = { name: 120, location: 120, description: 2000 } as const;
const record = (v: unknown): v is Record<string, unknown> =>
  !!v && typeof v === "object" && !Array.isArray(v);
const isKind = (v: unknown): v is OfferKind =>
  typeof v === "string" && Object.hasOwn(tools, v);

export function readDraft(value: unknown): OfferDraft | null {
  if (!record(value) || !isKind(value.kind)) return null;
  for (const [key, item] of Object.entries(value)) {
    if (key === "kind") continue;
    if (key === "weekday") {
      if (!Number.isInteger(item) || Number(item) < 1 || Number(item) > 7) {
        return null;
      }
    } else if (key === "name" || key === "location" || key === "description") {
      if (
        typeof item !== "string" || !item.trim() || item.length > LIMITS[key]
      ) return null;
    } else return null;
  }
  return value as OfferDraft;
}

function toPlan({ kind, name, weekday, ...rest }: OfferDraft): Draft {
  return {
    tool: tools[kind],
    args: {
      intent: "create",
      ...rest,
      ...(name ? { [kind === "camp" ? "title" : "name"]: name } : {}),
      ...(weekday ? { day: DAYS[weekday - 1] } : {}),
    },
  };
}

function fromPlan({ tool, args }: Draft): OfferDraft {
  const name = args.title ?? args.name;
  const { description, location, day } = args;
  return {
    kind: tool === "save_camp"
      ? "camp"
      : tool === "save_activity"
      ? "activity"
      : "course",
    ...(typeof name === "string" ? { name } : {}),
    ...(typeof description === "string" ? { description } : {}),
    ...(typeof location === "string" ? { location } : {}),
    ...(typeof day === "string" ? { weekday: weekdayNumber(day) } : {}),
  };
}

const kinds: Record<OfferKind, RegExp> = {
  course: /\b(?:curs(?!ant|a\b|e\b|ei\b|el)\w*|grup[ae]\w*|antrenament\w*)\b/,
  activity: /\b(?:activitat\w*|curs(?:a|e|ei|ele|elor))\b/,
  camp: /\b(?:tabar|taber)\w*\b/,
};
export function namedKind(message: string): OfferKind | undefined {
  const text = blanked(message);
  const found = (Object.keys(kinds) as OfferKind[]).filter((kind) =>
    kinds[kind].test(text)
  );
  return found.length === 1 ? found[0] : undefined;
}

const making =
  /\b(?:cree\w*|creez|creem|adaug\w*|nou|noua|vreau\s+(?:un|o|sa\s+(?:fac|fiu|am|deschid|pun|organizez))|fac|facem|fa|deschid\w*|organiz\w*|pornesc|pornim|incepem)\b/;
const editing =
  /^\W*(?:(?:te rog|va rog|as vrea sa|vreau sa|vrem sa|poti sa|poti)\s+)*(?:schimb\w*|modific\w*|edit\w*|mut\w*|redenum\w*|sterg\w*|anul\w*|dezactiv\w*|activ(?:eaza|ez)|inchid\w*|actualiz\w*|copiaz\w*|opreste)\b/;
export const existingReply =
  "Aici pregătesc doar oferte noi. Pentru una existentă, deschide „Cursuri”, „Activități” sau „Tabere” și apasă „Editează”.";
const changesExisting = (message: string) => {
  const text = blanked(message);
  return editing.test(text) && !making.test(text);
};

const numbersNote = "Prețul, locurile și orele se completează în formular.";
const onlyNumbers = (message: string) =>
  formOnly(message) && !namedKind(message) && !described(message) &&
  !titled(message) && !mentionsAnyDay(blanked(message)) &&
  !/\[T\d+\]/.test(outgoing(message, false, true).text);

const choose = "Ce vrei să adaugi: un curs, o activitate sau o tabără?";
const unread =
  "Nu am înțeles detaliile. Deschide formularul și completează-le acolo.";
const labels = {
  name: ["numele", "Verifică-l"],
  description: ["descrierea", "Verific-o"],
  location: ["locul", "Verifică-l"],
  weekday: ["ziua", "Verific-o"],
} as const;
function filledNote(draft: OfferDraft, previous?: OfferDraft) {
  const keys = (Object.keys(labels) as (keyof typeof labels)[]).filter((key) =>
    draft[key] !== undefined && draft[key] !== previous?.[key]
  );
  if (!keys.length) return;
  const names = keys.map((key) => labels[key][0]);
  const last = names.pop();
  const listed = names.length ? `${names.join(", ")} și ${last}` : last;
  const check = keys.length > 1 ? "Verifică-le" : labels[keys[0]][1];
  return `Am completat: ${listed}. ${check} și adaugă restul în formular.`;
}
const join = (...parts: (string | undefined)[]) =>
  parts.filter(Boolean).join(" ");

export async function prepareOffer(
  source: string,
  role: "CLUB" | "COACH",
  previous: OfferDraft | undefined,
  send: Send | null,
): Promise<OfferAnswer> {
  const guess = namedKind(source);
  const kept = previous ?? (guess ? { kind: guess } : undefined);
  const shown = kept ? { draft: kept } : {};
  const request = offerRequest(source);
  if (looksSensitive(source)) {
    return { status: "stopped", ...shown, reply: stopReply.person };
  }
  const stop = stopAnswer(request);
  if (stop) {
    const long = (described(request.message)?.value.length ?? 0) >
      LIMITS.description;
    return {
      status: long ? "clarify" : "stopped",
      ...shown,
      reply: stop.reply,
    };
  }
  if (asksOffer(request.message)) {
    return { status: "clarify", ...shown, reply: offerReply };
  }
  if (onlyNumbers(request.message)) {
    return {
      status: "form",
      ...shown,
      reply: join(numbersNote, kept ? undefined : choose),
    };
  }
  if (!previous && changesExisting(source)) {
    return { status: "clarify", reply: existingReply };
  }
  if (!request.message.trim()) {
    return {
      status: "clarify",
      ...shown,
      reply: kept ? unread : choose,
    };
  }
  const plan: Plan = await createStrictLunaPlan(send, guess)(
    {
      message: request.message,
      locationId: null,
      ...(previous ? { draft: toPlan(previous) } : {}),
    },
    null,
    { role },
  );
  if (plan.cancelled) return { status: "cancelled" };
  if (plan.form) return { status: "form", ...shown, reply: plan.reply };
  if (plan.needsInput || !plan.draft) {
    return {
      status: "clarify",
      ...shown,
      reply: kept ? unread : choose,
    };
  }
  const draft = fromPlan(plan.draft);
  if (!previous && guess && guess !== draft.kind) {
    return { status: "clarify", reply: choose };
  }
  const unsure = (key: "name" | "location") =>
    draft[key] !== previous?.[key] && /\p{N}/u.test(draft[key] ?? "") &&
    draft[key] !== titled(request.message)?.value &&
    formOnly(draft[key] ?? "");
  const dropped = {
    name: unsure("name") ||
      draft.name !== previous?.name && soldTitle(request.message),
    location: unsure("location"),
    description: draft.description !== previous?.description &&
      soldText(request.message),
  };
  for (const key of ["name", "location", "description"] as const) {
    if (!dropped[key]) continue;
    if (previous?.[key] === undefined) delete draft[key];
    else draft[key] = previous[key];
  }
  const changed = draft.description !== previous?.description
    ? descriptionNote(draft.description ?? "")
    : [];
  const note = join(filledNote(draft, previous) ?? unread, ...changed);
  return { status: "proposal", draft, note };
}

import type {
  MotiConfig,
  MotiDeps,
  Reservation,
} from "../moti-guide/handler.ts";
import {
  MAX_SETTLEMENT_MICRO_USD,
  usageMicroUsd,
} from "../moti-guide/model.ts";
import {
  ACTING_AS_MESSAGES,
  type ActingAs,
  actingSubject,
  readActingAs,
} from "../_shared/acting-as.ts";
import type { LunaRequest } from "../_shared/moti-agent/luna-strict.ts";
import { callModel, reservationMicroUsd } from "./model.ts";
import { type OfferDraft, prepareOffer, readDraft } from "./proposal.ts";

export const MAX_MESSAGE_LENGTH = 2_000;
export const MAX_BODY_BYTES = 20_000;
export const MODEL_TIMEOUT_MS = 8_000;

export type OfferDeps =
  & Pick<
    MotiDeps,
    | "authenticate"
    | "activeRole"
    | "ownsClub"
    | "reserve"
    | "settle"
    | "keep"
    | "stopMonth"
    | "fetch"
    | "log"
    | "timeoutMs"
  >
  & { config(): MotiConfig & { model: boolean } };

type Reason = "off" | "limit" | "failed";
const replies: Record<Reason, string> = {
  off:
    "Moti nu poate pregăti oferte acum. Poți completa direct formularul, ca până acum.",
  limit:
    "S-a atins limita de mesaje pentru Moti. Încearcă mai târziu sau completează direct formularul.",
  failed:
    "Moti nu a putut răspunde. Încearcă din nou sau completează direct formularul.",
};

const json = (status: number, body: Record<string, unknown>) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });

type Input = { message: string; draft?: OfferDraft; as?: ActingAs };
async function readInput(req: Request): Promise<Input | null> {
  const raw = await req.text().catch(() => null);
  if (raw === null || new TextEncoder().encode(raw).length > MAX_BODY_BYTES) {
    return null;
  }
  let body: unknown;
  try {
    body = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!body || typeof body !== "object" || Array.isArray(body)) return null;
  const { message, draft: given, as: subject, ...rest } = body as Record<
    string,
    unknown
  >;
  const as = readActingAs(subject);
  const draft = given === undefined ? undefined : readDraft(given);
  if (
    Object.keys(rest).length || as === null || draft === null ||
    typeof message !== "string" || !message.trim() ||
    message.length > MAX_MESSAGE_LENGTH
  ) return null;
  return {
    message: message.trim(),
    ...(draft ? { draft } : {}),
    ...(as ? { as } : {}),
  };
}

export function createOfferHandler(deps: OfferDeps) {
  let stoppedByOverrun = false;

  async function charge(
    { callId, month }: Extract<Reservation, { status: "ok" }>,
    reserved: number,
    actual: number | null,
  ) {
    const failed = (outcome: string) =>
      deps.log({ event: "moti_offer", outcome });
    if (actual === null) {
      await deps.keep(callId).catch(() => failed("keep_failed"));
      return;
    }
    const settled = await deps.settle(callId, actual)
      .then(() => true, () => false);
    if (!settled) failed("settle_failed");
    if (actual <= reserved) return;
    deps.log({
      event: "moti_usage_over_reservation",
      reservedMicroUsd: reserved,
      actualMicroUsd: actual,
    });
    if (settled) return;
    stoppedByOverrun = true;
    await deps.stopMonth(month).catch(() => failed("stop_failed"));
  }

  async function ask(userId: string, config: MotiConfig, body: LunaRequest) {
    const reserved = reservationMicroUsd(body);
    const reservation = await deps.reserve(userId, reserved).catch(() => null);
    if (!reservation) return { reason: "failed" as const };
    if (reservation.status !== "ok") {
      return {
        reason: reservation.status === "unconfirmed"
          ? "failed" as const
          : "limit" as const,
      };
    }
    if (reservation.alert) {
      deps.log({
        event: "moti_budget_alert",
        month: reservation.month,
        usedMicroUsd: reservation.usedMicroUsd,
        capMicroUsd: reservation.capMicroUsd,
      });
    }
    const outcome = await callModel(
      deps.fetch,
      config,
      body,
      deps.timeoutMs ?? MODEL_TIMEOUT_MS,
    );
    const actual = outcome.kind === "refused"
      ? 0
      : outcome.kind === "answer" && outcome.usage
      ? Math.min(usageMicroUsd(outcome.usage), MAX_SETTLEMENT_MICRO_USD)
      : null;
    await charge(reservation, reserved, actual);
    return outcome.kind === "answer" && outcome.value !== null
      ? { value: outcome.value }
      : { reason: "failed" as const };
  }

  return async (req: Request): Promise<Response> => {
    if (req.method !== "POST") {
      return json(405, { error: "method_not_allowed" });
    }
    const userId = await deps.authenticate(req);
    if (!userId) return json(401, { error: "unauthorized" });
    const accountRole = await deps.activeRole(userId);
    if (accountRole !== "COACH" && accountRole !== "CLUB") {
      return json(403, { error: "forbidden" });
    }
    const input = await readInput(req);
    if (!input) return json(400, { error: "invalid_input" });
    const subject = actingSubject(accountRole, input.as);
    if (subject === "forbidden") {
      return json(403, {
        error: "forbidden",
        message: ACTING_AS_MESSAGES.CLUB_CANNOT_ACT_AS_COACH,
      });
    }
    if (
      subject === "club" && accountRole === "COACH" &&
      !await deps.ownsClub(userId)
    ) {
      return json(403, {
        error: "club_not_owned",
        message: ACTING_AS_MESSAGES.CLUB_NOT_OWNED,
      });
    }
    const role = subject === "club" ? "CLUB" : "COACH";
    const unavailable = (reason: Reason) => {
      deps.log({ event: "moti_offer", outcome: reason, role });
      return json(200, {
        status: "unavailable",
        reason,
        reply: replies[reason],
      });
    };
    const config = deps.config();
    if (!config.enabled || config.model && !config.apiKey) {
      return unavailable("off");
    }
    if (config.model && stoppedByOverrun) return unavailable("limit");

    let reason: Reason | undefined;
    const answer = await prepareOffer(
      input.message,
      role,
      input.draft,
      config.model
        ? async (body) => {
          const result = await ask(userId, config, body);
          if ("value" in result) return result.value;
          reason = result.reason;
        }
        : null,
    );
    if (reason) return unavailable(reason);
    deps.log({ event: "moti_offer", outcome: answer.status, role });
    return json(200, answer);
  };
}

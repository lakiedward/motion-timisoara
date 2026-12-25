import { MOTI_QUESTION_MAX } from "../_shared/moti/privacy.ts";
import {
  asksAboutOfferFeedback,
  isFeedbackGuide,
} from "../_shared/moti/feedback-scope.ts";
import {
  ACTING_AS_MESSAGES,
  type ActingAs,
  actingSubject,
  readActingAs,
} from "../_shared/acting-as.ts";
import {
  buildModelRequest,
  callModel,
  type GuideForModel,
  MAX_REQUEST_BYTES,
  MAX_RESERVATION_MICRO_USD,
  MAX_SETTLEMENT_MICRO_USD,
  requestBytes,
  reservationMicroUsd,
  usageMicroUsd,
} from "./model.ts";

export const MAX_QUESTION_LENGTH = MOTI_QUESTION_MAX;
export const MAX_BODY_BYTES = 4_000;
export const MODEL_TIMEOUT_MS = 8_000;
const INPUT_KEYS = ["question", "screen", "as"];

export type MotiStatus = "match" | "clarify" | "none" | "sensitive" | "unavailable";

export type MotiConfig = { enabled: boolean; apiKey: string; baseUrl: string };

export type Reservation =
  | {
    status: "ok";
    callId: string;
    month: string;
    usedMicroUsd: number;
    capMicroUsd: number;
    alert: boolean;
  }
  | { status: "rate_limited" | "busy" | "unconfirmed" | "pilot_limit" | "budget" };

export type MotiLogEvent = Record<string, string | number | boolean>;

export type MotiDeps = {
  authenticate(req: Request): Promise<string | null>;
  activeRole(userId: string): Promise<string | null>;
  ownsClub(userId: string): Promise<boolean>;
  isScreen(key: string): boolean;
  guidesForRole(role: "COACH" | "CLUB"): readonly GuideForModel[];
  looksSensitive(text: string): boolean;
  config(): MotiConfig;
  reserve(userId: string, amountMicroUsd: number): Promise<Reservation>;
  settle(callId: string, actualMicroUsd: number): Promise<void>;
  keep(callId: string): Promise<void>;
  stopMonth(month: string): Promise<void>;
  fetch: typeof fetch;
  log(event: MotiLogEvent): void;
  timeoutMs?: number;
};

function json(status: number, body: Record<string, unknown>): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

async function readInput(
  req: Request,
  isScreen: (key: string) => boolean,
): Promise<{ question: string; screen: string; as?: ActingAs } | null> {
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
  const keys = Object.keys(body);
  if (
    keys.some((key) => !INPUT_KEYS.includes(key)) ||
    !keys.includes("question") || !keys.includes("screen")
  ) {
    return null;
  }
  const { question, screen } = body as Record<string, unknown>;
  const as = readActingAs((body as Record<string, unknown>).as);
  if (as === null) return null;
  if (typeof question !== "string" || typeof screen !== "string") return null;
  const trimmed = question.trim();
  if (trimmed.length === 0 || trimmed.length > MAX_QUESTION_LENGTH) return null;
  if (!isScreen(screen)) return null;
  return as ? { question: trimmed, screen, as } : { question: trimmed, screen };
}

export function createMotiHandler(deps: MotiDeps) {
  let stoppedByOverrun = false;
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
    const input = await readInput(req, deps.isScreen);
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
    const role: "COACH" | "CLUB" = subject === "club" ? "CLUB" : "COACH";

    const answer = (status: MotiStatus, outcome: string, guideId?: string) => {
      deps.log({ event: "moti_guide", outcome, role });
      return json(200, guideId ? { status, guideId } : { status });
    };

    if (deps.looksSensitive(input.question)) {
      return answer("sensitive", "sensitive");
    }
    const config = deps.config();
    if (!config.enabled || !config.apiKey) {
      return answer("unavailable", "off");
    }
    if (stoppedByOverrun) return answer("unavailable", "overrun_stop");
    const guides = deps.guidesForRole(role);
    if (guides.length === 0) return answer("none", "no_guides");

    const body = buildModelRequest(input.question, input.screen, guides);
    const bytes = requestBytes(body);
    const reserved = reservationMicroUsd(bytes);
    if (bytes > MAX_REQUEST_BYTES || reserved > MAX_RESERVATION_MICRO_USD) {
      return answer("unavailable", "request_too_large");
    }

    let reservation: Reservation;
    try {
      reservation = await deps.reserve(userId, reserved);
    } catch {
      return answer("unavailable", "reserve_failed");
    }
    if (reservation.status !== "ok") {
      return answer("unavailable", reservation.status);
    }
    if (reservation.alert) {
      deps.log({
        event: "moti_budget_alert",
        month: reservation.month,
        usedMicroUsd: reservation.usedMicroUsd,
        capMicroUsd: reservation.capMicroUsd,
      });
    }

    const allowedIds = new Set(guides.map((guide) => guide.id));
    const outcome = await callModel(
      deps.fetch,
      config.baseUrl,
      config.apiKey,
      body,
      allowedIds,
      deps.timeoutMs ?? MODEL_TIMEOUT_MS,
    );

    const actual = outcome.kind === "refused"
      ? 0
      : outcome.kind === "answer" && outcome.usage
      ? Math.min(usageMicroUsd(outcome.usage), MAX_SETTLEMENT_MICRO_USD)
      : null;
    const overrun = actual !== null && actual > reserved;
    if (overrun) {
      deps.log({
        event: "moti_usage_over_reservation",
        reservedMicroUsd: reserved,
        actualMicroUsd: actual,
      });
    }
    if (actual === null) {
      await deps.keep(reservation.callId).catch(() =>
        deps.log({ event: "moti_guide", outcome: "keep_failed", role })
      );
    } else {
      const settled = await deps.settle(reservation.callId, actual)
        .then(() => true, () => false);
      if (!settled) {
        deps.log({ event: "moti_guide", outcome: "settle_failed", role });
      }
      if (overrun && !settled) {
        stoppedByOverrun = true;
        await deps.stopMonth(reservation.month).catch(() =>
          deps.log({ event: "moti_guide", outcome: "stop_failed", role })
        );
      }
    }

    if (outcome.kind === "refused") return answer("unavailable", "provider_refused");
    if (outcome.kind === "unknown") return answer("unavailable", "provider_failed");
    if (!outcome.choice) return answer("unavailable", "unreadable_answer");
    if (outcome.choice.status === "match") {
      if (
        isFeedbackGuide(outcome.choice.guideId) &&
        !asksAboutOfferFeedback(input.question)
      ) {
        return answer("none", "feedback_out_of_scope");
      }
      return answer("match", "match", outcome.choice.guideId);
    }
    return answer(outcome.choice.status, outcome.choice.status);
  };
}

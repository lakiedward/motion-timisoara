import {
  INPUT_NANO_USD_PER_TOKEN,
  MESSAGE_OVERHEAD_TOKENS,
  OUTPUT_NANO_USD_PER_TOKEN,
  readUsage,
  requestBytes,
  RESERVED_INPUT_NANO_USD_PER_TOKEN,
  type Usage,
} from "../moti-guide/model.ts";
import type { LunaRequest } from "../_shared/moti-agent/luna-strict.ts";
import type { LunaChatRequest } from "../_shared/moti-agent/luna-chat.ts";

export type OfferModelRequest = LunaRequest | LunaChatRequest;

export type ModelOutcome =
  | { kind: "answer"; value: unknown; usage: Usage | null }
  | { kind: "refused" | "unknown" };

export const reservationMicroUsd = (body: OfferModelRequest) =>
  Math.ceil(
    ((requestBytes(body) + MESSAGE_OVERHEAD_TOKENS) *
        Math.max(RESERVED_INPUT_NANO_USD_PER_TOKEN, INPUT_NANO_USD_PER_TOKEN) +
      body.max_output_tokens * OUTPUT_NANO_USD_PER_TOKEN) / 1000,
  );

type Part = { type?: unknown; text?: unknown };
type Item = { type?: unknown; content?: unknown };
export function readAnswer(payload: unknown): unknown {
  const { status, output } = (payload ?? {}) as Record<string, unknown>;
  if (status !== "completed" || !Array.isArray(output)) return null;
  const part = output.filter((item: Item | null) =>
    item?.type === "message" && Array.isArray(item.content)
  ).flatMap((item: Item) => item.content as Part[])
    .find((item) =>
      item?.type === "output_text" && typeof item.text === "string"
    );
  try {
    return part ? JSON.parse(String(part.text)) : null;
  } catch {
    return null;
  }
}

const NOT_PROCESSED = new Set([400, 401, 403, 404, 429]);
export async function callModel(
  fetcher: typeof fetch,
  { baseUrl, apiKey }: { baseUrl: string; apiKey: string },
  body: OfferModelRequest,
  timeoutMs: number,
): Promise<ModelOutcome> {
  try {
    const response = await fetcher(
      `${baseUrl.replace(/\/+$/, "")}/responses`,
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${apiKey}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(timeoutMs),
      },
    );
    if (!response.ok) {
      await response.body?.cancel();
      return {
        kind: NOT_PROCESSED.has(response.status) ? "refused" : "unknown",
      };
    }
    const payload = await response.json();
    return {
      kind: "answer",
      value: readAnswer(payload),
      usage: readUsage(payload),
    };
  } catch {
    return { kind: "unknown" };
  }
}

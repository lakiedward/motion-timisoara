import {
  createInterpreter,
  type Draft,
  type Plan,
  type Simulation,
} from "./interpreter.ts";
import { asksNumber } from "./request/form.ts";

type Turn = Parameters<Simulation>[0];
type LocalTurn = Turn & {
  hasSavedLocation: boolean;
  intent: "create" | "update";
};
type Input = { message: string; draft?: Draft; locationId: string | null };
const object = (x: unknown): x is Record<string, unknown> =>
  x !== null && typeof x === "object" && !Array.isArray(x);
const uuid = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
const blocked = (): Plan => ({
  needsInput: true,
  reply: "Precizează alegerea sau anulează propunerea.",
});

export function createOfflineLunaPlan(
  simulate: (turn: LocalTurn) => Promise<unknown>,
) {
  return async (
    input: Input,
    _meter: unknown,
    actor: { role: string },
  ): Promise<Plan> => {
    const { draft, message, locationId } = input;
    const role = actor.role;
    if (role !== "CLUB" && role !== "COACH") return blocked();
    const args = draft?.args;
    const intent = draft ? args?.intent : "create";
    if (intent !== "create" && intent !== "update") return blocked();
    if (
      draft &&
      (!["save_camp", "save_activity", "save_course"].includes(draft.tool) ||
        !object(args) ||
        (intent === "create"
          ? "id" in args
          : typeof args.id !== "string" || !uuid.test(args.id)))
    ) return blocked();
    const saved = typeof locationId === "string" && uuid.test(locationId) &&
        intent === "create" &&
        !args?.location && !args?.locationId
      ? locationId
      : null;
    let useSaved = false;
    const interpret = createInterpreter(role, async (turn) => {
      const response = await simulate({
        ...turn,
        intent,
        hasSavedLocation: !!saved,
      });
      if (asksNumber(response)) return response;
      if (!object(response)) return;
      if (response.kind === "cancel" || response.kind === "clarify") {
        return response;
      }
      if (response.kind !== "patch" || !object(response.changes)) return;
      const { evidence, useSavedLocation, ...patch } = response;
      if (
        useSavedLocation !== undefined && typeof useSavedLocation !== "boolean"
      ) return;
      if (useSavedLocation === true) {
        if (!saved || "location" in response.changes) return;
        useSaved = true;
      }
      if (
        !object(evidence) ||
        Object.keys(evidence).length !== Object.keys(response.changes).length
      ) return;
      const spans = new Set<string>();
      for (const field of Object.keys(response.changes)) {
        const span = evidence[field];
        if (
          typeof span !== "string" || !span.trim() || !message.includes(span) ||
          spans.has(span)
        ) return;
        spans.add(span);
      }
      return patch;
    });
    const plan = await interpret({ message, draft });
    if (plan.needsInput && !plan.draft && draft) {
      return { ...plan, draft: structuredClone(draft) };
    }
    if (useSaved && saved && plan.draft && !plan.needsInput) {
      plan.draft.args.locationId = saved;
    }
    return plan;
  };
}

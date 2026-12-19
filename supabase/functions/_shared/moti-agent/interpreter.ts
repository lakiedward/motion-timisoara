import { asksNumber, formAnswer } from "./request/form.ts";
import { described } from "./request/text.ts";
import { chosenDay, weekdayNumber } from "./request/weekday.ts";

type Tool = "save_camp" | "save_course" | "save_activity";
export type Draft = { tool: Tool; args: Record<string, unknown> };
export type Plan = {
  reply: string;
  needsInput?: boolean;
  draft?: Draft;
  cancelled?: boolean;
  form?: true;
  local?: true;
};
export type Simulation = (
  turn: { message: string; tool?: Tool; fields: string[] },
) => Promise<unknown>;
const question = "Ce anume vrei să modifici?";
const days = [
  "luni",
  "marți",
  "miercuri",
  "joi",
  "vineri",
  "sâmbătă",
  "duminică",
];
const record = (o: unknown): o is Record<string, unknown> =>
  !!o && typeof o === "object" && !Array.isArray(o);
const exact = (o: Record<string, unknown>, keys: string[]) =>
  Object.keys(o).length === keys.length &&
  keys.every((k) => Object.hasOwn(o, k));
function valid(field: string, value: unknown) {
  switch (field) {
    case "frequency":
      return value === "weekly";
    case "day":
      return typeof value === "string" && days.includes(value);
    case "location":
    case "name":
      return typeof value === "string" && value.trim() === value &&
        value.length > 0 && value.length <= 120 && !/[\p{C}]/u.test(value);
    case "description":
      return typeof value === "string" && value.trim() === value &&
        value.length > 0 && value.length <= 2000 &&
        !/[^\P{Cc}\n\r\t]/u.test(value);
    default:
      return false;
  }
}
export function createInterpreter(
  role: "CLUB" | "COACH",
  simulate: Simulation,
) {
  return async (
    { message, draft }: { message: string; draft?: Draft },
  ): Promise<Plan> => {
    const refuse = (): Plan => ({
      needsInput: true,
      reply: question,
      ...(draft ? { draft: structuredClone(draft) } : {}),
    });
    if (
      !["CLUB", "COACH"].includes(role) || typeof message !== "string" ||
      !message.trim() || message.length > 2000
    ) return refuse();
    const args = structuredClone(draft?.args ?? { intent: "create" });
    let result: unknown;
    try {
      result = await simulate({
        message,
        tool: draft?.tool,
        fields: ["name", "location", "day", "frequency", "description"].filter((
          k,
        ) =>
          Object.hasOwn(args, k) || k === "name" && Object.hasOwn(args, "title")
        ),
      });
    } catch {
      return refuse();
    }
    if (record(result) && result.kind === "cancel" && exact(result, ["kind"])) {
      return { cancelled: true, reply: "Am anulat propunerea." };
    }
    if (asksNumber(result)) return formAnswer(message, draft);
    if (!record(result)) return refuse();
    const tool = result.tool;
    if (
      (tool !== "save_camp" && tool !== "save_course" &&
        tool !== "save_activity") || (draft && tool !== draft.tool)
    ) return refuse();
    if (
      tool === "save_camp" && result.kind === "clarify" &&
      result.field === "source" && exact(result, ["kind", "tool", "field"])
    ) {
      return {
        needsInput: true,
        reply:
          "Nu am acces la tabăra de anul trecut. Ce tabără alegi ca model pentru noua descriere?",
      };
    }
    if (
      result.kind !== "patch" || !exact(result, ["kind", "tool", "changes"]) ||
      !record(result.changes)
    ) return refuse();
    const changes = result.changes;
    const keys = Object.keys(changes);
    if (!keys.length || keys.some((k) => !valid(k, changes[k]))) {
      return refuse();
    }
    const value = described(message)?.value;
    if (value !== changes.description) return refuse();
    if (changes.frequency !== undefined && tool !== "save_course") {
      return refuse();
    }
    const text = message.toLocaleLowerCase("ro");
    if (
      changes.location !== undefined && args.locationId ||
      changes.day !== undefined &&
        !chosenDay(message, String(changes.day), !draft) ||
      [changes.name, changes.location].some((v) =>
        v !== undefined && !text.includes(String(v).toLocaleLowerCase("ro"))
      )
    ) return refuse();
    const next: Record<string, unknown> = { ...args, ...changes };
    if (tool === "save_camp" && changes.name !== undefined) {
      next.title = changes.name;
      delete next.name;
    }
    if (
      tool === "save_course" && typeof changes.day === "string" &&
      Array.isArray(args.schedule)
    ) {
      if (args.schedule.length !== 1 || !record(args.schedule[0])) {
        return refuse();
      }
      next.schedule = [{
        ...args.schedule[0],
        weekday: weekdayNumber(changes.day),
      }];
      delete next.day;
    }
    return {
      reply: "Verifică propunerea înainte de confirmare.",
      draft: { tool, args: next },
    };
  };
}

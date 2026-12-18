import type { Draft, Prepared } from "./contract.ts";
import { Refusal, type Session } from "./handler.ts";
import {
  generateOccurrenceSlots,
  isEndAfterStart,
  parseRuleForGeneration,
  type ProgramDay,
  programToRule,
} from "../mcp/lib/occurrences.ts";

type Receipt = Record<string, unknown>;
type Store<T extends Session> = {
  revision: (s: T, d: Draft) => Promise<string>;
  prepare: (s: T, d: Draft) => Promise<Prepared>;
  hero: (s: T, d: Draft) => Promise<string>;
  write: (s: T, id: string) => Promise<Receipt>;
  verify: (s: T, id: string) => Promise<Receipt>;
};

// Local adapter only. Commit stores the receipt with the object. Verification
// may run in a later request, but never repeats the mutation.
export function atomicOffers<T extends Session>(store: Store<T>) {
  return {
    async prepareOperation(s: T, input: Draft) {
      const editing = input.tool === "save_activity" &&
        input.args.intent === "update";
      if (editing) {
        const keys = Object.keys(input.args).filter((k) =>
          k !== "intent" && k !== "id"
        );
        const editable = [
          "name",
          "activityDate",
          "startTime",
          "endTime",
          "locationId",
          "capacity",
          "price",
        ];
        if (!keys.length || keys.some((k) => !editable.includes(k))) {
          throw new Refusal("INVALID", 400);
        }
        for (const k of ["startTime", "endTime"]) {
          if (
            k in input.args &&
            !/^([01]\d|2[0-3]):[0-5]\d$/.test(String(input.args[k]))
          ) throw new Refusal("INVALID", 400);
        }
        if ("activityDate" in input.args) {
          const day = new Date(String(input.args.activityDate) + "T00:00:00Z");
          if (
            !Number.isFinite(day.getTime()) ||
            day.toISOString().slice(0, 10) !== input.args.activityDate
          ) throw new Refusal("INVALID", 400);
        }
      }
      const revision = await store.revision(s, input);
      if (!revision) throw new Refusal("STALE");
      const prepared = await store.prepare(s, input);
      const x = prepared.draft.args;
      const activity = prepared.draft.tool === "save_activity";
      const camp = prepared.draft.tool === "save_camp";
      if (x.intent === "update") {
        if (
          !activity && Object.keys(x).sort().join() !==
            (camp ? "id,intent,title" : "id,intent,name")
        ) throw Error("rename only");
        return { ...prepared, revision };
      }
      if (
        x.intent !== "create" || x.currency !== "RON" || x.packages ||
        (x.coachId && !(activity && s.role === "CLUB")) || x.eurRonRateMicros
      ) throw Error("unsupported offer");
      if (activity) {
        const date = new Date(String(x.activityDate) + "T00:00:00Z");
        if (
          !Number.isFinite(date.getTime()) ||
          date.toISOString().slice(0, 10) !== x.activityDate ||
          !isEndAfterStart(String(x.startTime), String(x.endTime)) ||
          (x.ageFrom != null && x.ageTo != null &&
            Number(x.ageFrom) > Number(x.ageTo))
        ) throw Error("invalid activity");
      }
      const rule = camp || activity
        ? undefined
        : programToRule(x.schedule as ProgramDay[]);
      return {
        ...prepared,
        revision,
        hero: await store.hero(s, prepared.draft),
        rule,
        slots: rule
          ? generateOccurrenceSlots(parseRuleForGeneration(rule), new Date())
          : undefined,
      };
    },
    async confirm(s: T, id: string) {
      const receipt = await store.write(s, id);
      if (receipt.status !== "partial") return receipt;
      try {
        return await store.verify(s, id);
      } catch {
        return receipt;
      }
    },
  };
}

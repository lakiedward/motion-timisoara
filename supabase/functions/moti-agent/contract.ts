export type Draft = {
  tool: "save_camp" | "save_course" | "save_activity";
  args: Record<string, unknown>;
};
export type Prepared = {
  draft: Draft;
  version: string;
  summary: string;
  effects: string[];
};
export type Meter = {
  reserve: (maxBani: number) => Promise<string>;
  settle: (
    id: string,
    actualBani: number | null,
    success: boolean,
  ) => Promise<void>;
};
export type PlanInput = {
  message: string;
  context: string[];
  draft?: Draft;
  locationId: string | null;
};
export type Plan = {
  reply: string;
  draft?: Draft;
  drafts?: Draft[];
  cancelled?: boolean;
  needsInput?: boolean;
};
export type Outcome = { status: "succeeded" | "partial"; result: unknown };
export type AgentRequest =
  & { requestId: string; accountId: string }
  & (
    | { action: "plan"; message: string; context?: string[]; draft?: Draft }
    | { action: "prepare"; draft: Draft }
    | { action: "confirm" | "cancel"; confirmationId: string }
    | { action: "memory.set"; locationId: string }
    | { action: "memory.delete" | "memory.get" | "usage" | "history" }
  );
export type Usage = {
  month: string;
  usedBani: number;
  reservedBani: number;
  billableBani: number;
  budgetBani: number;
  warning: boolean;
  blocked: boolean;
  unknownCost: boolean;
  overrun: boolean;
};
export type Preview = Prepared & { confirmationId: string; expiresAt: string };

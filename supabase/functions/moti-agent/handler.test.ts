import { createHandler } from "./handler.ts";
import type { Draft, Outcome, Prepared } from "./contract.ts";
function assert(v: unknown): asserts v {
  if (!v) throw Error("assertion failed");
}
function pilot(role = "COACH") {
  const accountId = crypto.randomUUID();
  let locationId: string | null = null,
    version = "1",
    writes = 0,
    auth = true,
    enabled = true,
    calls = 0;
  const saved: Draft[] = [];
  let ticket = "", preview: Prepared | undefined, cached: Outcome | undefined;
  const session = {
    userId: accountId,
    payer: accountId,
    role,
    async state(
      op: string,
      d: Record<string, unknown>,
    ): Promise<Record<string, unknown>> {
      await Promise.resolve(); // yield between concurrent requests
      switch (op) {
        case "prepare":
          ticket = crypto.randomUUID();
          preview = d.preview as Prepared;
          return { confirmationId: ticket };
        case "confirm": {
          if (ticket !== d.confirmationId) return { error: "CONFLICT" };
          if (cached) return { cached };
          if (!preview) return { error: "CONFLICT" };
          const p = preview;
          preview = undefined;
          return { preview: p };
        }
        case "finish":
          cached = d.outcome as Outcome;
          return {};
        case "memory.set":
          locationId = String(d.locationId);
          break;
        case "memory.delete":
          locationId = null;
          break;
        case "reserve":
          return { id: crypto.randomUUID() };
        case "settle":
          calls++;
          break;
      }
      return { locationId };
    },
  };
  const handler = createHandler({
    enabled: () => enabled,
    authenticate: () => Promise.resolve(auth ? session : null),
    async plan({ message, locationId }, meter) {
      if (message === "cancel") return { reply: "Anulat", cancelled: true };
      if (message === "activity") {
        return {
          reply: "Ora?",
          needsInput: true,
          draft: {
            tool: "save_activity",
            args: { intent: "create", pending: { start: "10:00" } },
          },
        };
      }
      const id = await meter.reserve(10);
      await meter.settle(id, 5, true);
      if (message === "multiple") {
        return {
          reply: "Choose",
          drafts: [{ tool: "save_camp", args: {} }, {
            tool: "save_course",
            args: {},
          }],
        };
      }
      return message === "tabără"
        ? {
          reply: "450 lei avans, 1050 lei rest",
          draft: {
            tool: "save_camp",
            args: { capacity: 30, price: 150000, deposit: 30 },
          },
        }
        : {
          reply: "Curs",
          draft: { tool: "save_course", args: { locationId } },
        };
    },
    operations: {
      prepareOperation(_, draft) {
        return Promise.resolve({
          draft,
          summary: draft.tool,
          effects: ["save"],
          version,
        });
      },
      async executeOperation(_, p) {
        await Promise.resolve();
        writes++;
        saved.push(p.draft);
        return { status: "succeeded", result: saved.at(-1) };
      },
    },
  });
  return {
    saved,
    change: () => version = "2",
    disable: () => enabled = false,
    logout: () => auth = false,
    count: () => ({ writes, calls }),
    async send(action: string, extra: Record<string, unknown> = {}) {
      const response = await handler(
        new Request("http://localhost", {
          method: "POST",
          body: JSON.stringify({
            accountId,
            requestId: crypto.randomUUID(),
            action,
            ...extra,
          }),
        }),
      );
      return await response.json();
    },
  };
}
Deno.test("dialogue keeps cancellation and clarification flags and refuses pending activity drafts", async () => {
  const p = pilot();
  const plan = await p.send("plan", { message: "activity" });
  assert(plan.data.needsInput && plan.data.draft.tool === "save_activity");
  const draft = plan.data.draft;
  draft.args.heroFileId = crypto.randomUUID();
  assert((await p.send("prepare", { draft })).error.code === "INVALID");
  assert((await p.send("plan", { message: "cancel", draft })).data.cancelled);
  assert(!p.count().writes && !p.count().calls);
});
Deno.test("club: concurrent confirmation executes once and retry reads result", async () => {
  const p = pilot("CLUB");
  const plan = await p.send("plan", { message: "tabără" });
  assert(p.count().calls === 1 && p.count().writes === 0);
  const { confirmationId } = (await p.send("prepare", {
    draft: {
      ...plan.data.draft,
      args: {
        ...plan.data.draft.args,
        intent: "create",
        heroFileId: crypto.randomUUID(),
      },
    },
  })).data;
  const confirm = () => p.send("confirm", { confirmationId });
  assert(
    !(await p.send("confirm", {
      confirmationId,
      draft: {
        ...plan.data.draft,
        args: {
          ...plan.data.draft.args,
          intent: "create",
          heroFileId: crypto.randomUUID(),
        },
      },
    })).ok,
  );
  const results = await Promise.all([confirm(), confirm()]);
  assert(results.some((x) => x.ok) && p.count().writes === 1);
  assert(
    (await confirm()).data.result.args.capacity === 30 &&
      p.count().writes === 1,
  );
});
Deno.test("coach: preference survives a new plan and can be forgotten", async () => {
  const p = pilot(), locationId = crypto.randomUUID();
  await p.send("memory.set", { locationId });
  const plan = await p.send("plan", { message: "curs" });
  const { confirmationId } = (await p.send("prepare", {
    draft: {
      ...plan.data.draft,
      args: {
        ...plan.data.draft.args,
        intent: "create",
        heroFileId: crypto.randomUUID(),
      },
    },
  })).data;
  await p.send("confirm", { confirmationId });
  assert(p.saved[0].args.locationId === locationId);
  await p.send("memory.delete");
  assert(
    (await p.send("plan", { message: "curs" })).data.draft.args.locationId ===
      null,
  );
});
Deno.test("stale plan and unknown tools cannot write", async () => {
  const p = pilot();
  assert(
    !(await p.send("prepare", { draft: { tool: "delete", args: {} } })).ok,
  );
  const { confirmationId } = (await p.send("prepare", {
    draft: {
      tool: "save_camp",
      args: { intent: "create", heroFileId: crypto.randomUUID() },
    },
  })).data;
  p.change();
  assert((await p.send("confirm", { confirmationId })).error.code === "STALE");
  assert(p.count().writes === 0);
});
Deno.test("disabled, signed out, account switch, parent and injected payer denied", async () => {
  const p = pilot();
  assert(!(await p.send("usage", { accountId: crypto.randomUUID() })).ok);
  assert(!(await p.send("usage", { payer: crypto.randomUUID() })).ok);
  assert(!(await pilot("PARENT").send("usage")).ok);
  p.logout();
  assert((await p.send("usage")).error.code === "AUTH");
  p.disable();
  assert((await p.send("usage")).error.code === "DISABLED");
});

Deno.test("alternatives remain independent and never execute from plan", async () => {
  const p = pilot();
  const { data } = await p.send("plan", { message: "multiple" });
  assert(data.drafts.length === 2 && !data.draft);
  assert(!(await p.send("prepare", { drafts: data.drafts })).ok);
  assert(p.count().writes === 0);
});

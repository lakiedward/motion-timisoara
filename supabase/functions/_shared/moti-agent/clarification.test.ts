import { deepStrictEqual as equal, throws } from "node:assert/strict";
import { createSessionPlan, offlineMetering } from "./luna.ts";
import { type Draft, selectProposal } from "./proposal.ts";
const fail = (): never => {
  throw Error("unexpected reservation or transport");
};
const meter = { reserve: fail, settle: fail };
const plan = createSessionPlan({
  ...offlineMetering,
  enabled: true,
  localDialogue: true,
  send: fail,
});
for (const role of ["COACH", "CLUB"]) {
  const turn = (message: string, draft?: Draft) =>
    plan({ message, draft, context: [], locationId: null }, meter, { role });
  const common = { intent: "update", id: crypto.randomUUID(), capacity: 10 };
  const activity: Draft = {
    tool: "save_activity",
    args: {
      ...common,
      name: "Atelier",
      price: 6000,
      locationId: crypto.randomUUID(),
    },
  };
  const camp: Draft = {
    tool: "save_camp",
    args: {
      ...common,
      title: "Vara",
      depositMode: "PERCENT",
      depositValue: 15,
    },
  };
  for (const sep of ["-", "–", "—"]) {
    for (
      const [request, field, prior, answer, delta] of [
        ["15" + sep + "20 locuri", "capacity", activity, "aleg 17 locuri", {
          capacity: 17,
        }],
        ["20" + sep + "30% avans", "percent", camp, "25%", {
          depositValue: 25,
        }],
        ["40" + sep + "50 lei", "price", activity, "45 lei", { price: 4500 }],
      ] as const
    ) {
      Deno.test(role + " clarify " + request, async () => {
        const saved = structuredClone(prior);
        const q = await turn(request, prior);
        equal(q.needsInput, true);
        equal(q.drafts, undefined);
        equal(q.draft?.args, {
          ...saved.args,
          pending: { clarification: field },
        });
        throws(() => selectProposal(q, 0));
        equal((await turn("da", q.draft)).draft, q.draft);
        const next = await turn(answer, q.draft);
        equal(selectProposal(next, 0).args, { ...saved.args, ...delta });
        equal((await turn("anulează", q.draft)).cancelled, true);
        equal(prior, saved);
      });
    }
  }
  Deno.test(
    role + " approximate time blocks selection until exact answer",
    async () => {
      const q = await turn("Pe la 18, cu 20 de locuri", activity);
      equal(q.needsInput, true);
      equal(q.draft?.args, {
        ...activity.args,
        capacity: 20,
        pending: { clarification: "time" },
      });
      throws(() => selectProposal(q, 0));
      throws(() => selectProposal({ draft: activity, needsInput: true }, 0));
      for (
        const msg of ["da", "la 17 sau la 18", "19 locuri", "pe la 18"]
      ) equal((await turn(msg, q.draft)).needsInput, true);
      const next = await turn("18:15", q.draft);
      equal(selectProposal(next, 0).args, {
        ...activity.args,
        capacity: 20,
        startTime: "18:15",
      });
      const a = await turn("Pe la 18, cu 20 de locuri", {
        ...activity,
        args: { ...activity.args, startTime: "16:00" },
      });
      equal(a.draft?.args.startTime, "16:00");
      equal((await turn("nu mai vreau să o salvez", q.draft)).cancelled, true);
    },
  );
  Deno.test(role + " table fragments stay local", async () => {
    for (const localDialogue of [true, false]) {
      const f = createSessionPlan({
        ...offlineMetering,
        enabled: true,
        localDialogue,
        send: fail,
      });
      for (
        const message of [
          "Curs Din tabel:\nzori | 2017-02-03 | grupa 4",
          "Curs Din tabel: copilul Test",
          "Curs Din tabel: 12 locuri",
        ]
      ) {
        const r = await f({ message, context: [], locationId: null }, meter, {
          role,
        });
        equal(r.needsInput, true);
        equal(r.draft, undefined);
        equal(r.reply.startsWith("Reformulează"), true);
      }
    }
  });
}
for (const role of ["COACH", "CLUB"]) {
  Deno.test(
    role + " unsolicited generated edits do not override prior local values",
    async () => {
      const args = {
        intent: "update",
        id: crypto.randomUUID(),
        locationId: crypto.randomUUID(),
        price: 7654,
        name: "Atelier",
        startTime: "17:45",
        endTime: "19:15",
        capacity: 8,
      };
      const requestBodies: string[] = [];
      const plan = createSessionPlan({
        ...offlineMetering,
        enabled: true,
        send: (body) => {
          requestBodies.push(body.input);
          return Promise.resolve({
            status: "completed",
            usage: { input_tokens: 100, output_tokens: 30 },
            output: [{
              type: "message",
              content: [{
                type: "output_text",
                text: JSON.stringify({
                  operations: [{
                    tool: "save_activity",
                    intent: "update",
                    args: JSON.stringify({
                      capacity: 12,
                      name: "Inventat",
                      startTime: "16:30",
                    }),
                    usePreference: false,
                  }],
                }),
              }],
            }],
          });
        },
      });
      const answer = await plan({
        draft: { tool: "save_activity", args },
        message: "Activitate cu 12 locuri",
        locationId: null,
        context: [],
      }, {
        reserve: () => Promise.resolve("mock"),
        settle: () => Promise.resolve(),
      }, { role });
      equal(requestBodies.map((s) => JSON.parse(s)), [{
        tool: "save_activity",
        intent: "update",
        filled: ["name", "capacity", "startTime", "endTime", "price"],
        capacity: 12,
      }]);
      equal(answer.draft?.args, { ...args, capacity: 12 });
    },
  );
}

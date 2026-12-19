import { deepStrictEqual as eq, ok } from "node:assert/strict";
import { createStrictLunaPlan, type LunaRequest } from "./luna-strict.ts";

const tool = "save_course";
const patch = (changes: object, evidence: object) => ({
  kind: "patch",
  tool,
  changes,
  evidence,
});
for (const role of ["CLUB", "COACH"]) {
  const run = async (message: string, answer: unknown) => {
    const sent: LunaRequest[] = [];
    const plan = await createStrictLunaPlan((body) => {
      sent.push(body);
      return Promise.resolve(answer);
    })({ message, locationId: null }, null, { role });
    return { plan, sent, args: plan.draft?.args };
  };

  Deno.test(role + " the request is bounded and minimal", async () => {
    const { sent } = await run("Curs de înot, luni la 17, 50 lei", {});
    const { instructions, input, ...config } = sent[0];
    eq(config, {
      model: "gpt-6-luna",
      reasoning: { effort: "none" },
      store: false,
      max_output_tokens: 256,
      text: { format: { type: "json_object" } },
    });
    ok(instructions.length < 2000);
    eq(
      input,
      "Return JSON. " +
        JSON.stringify({
          message: "Curs de înot, luni la [N1], [N2] lei",
          fields: [],
        }),
    );
    eq((await run("cursul și ședința ".repeat(200), {})).sent, []);
  });

  Deno.test(role + " numbers never fill a field", async () => {
    const message = "Curs la Sala Mare 50 lei, luni la 17";
    const good = patch({ location: "[T1]", day: "luni" }, {
      location: "la [T1]",
      day: "luni",
    });
    eq((await run(message, good)).args, {
      intent: "create",
      location: "Sala Mare",
      day: "luni",
    });
    const mixed = await run(
      message,
      patch({ location: "[N2]", day: "luni" }, {
        location: "[N2] lei",
        day: "luni",
      }),
    );
    eq(mixed.args, { intent: "create", day: "luni" });
    for (const changes of [{ price: 50 }, { capacity: 12 }, { time: "17" }]) {
      const result = await run(message, patch(changes, {}));
      eq([result.plan.form, result.args], [true, undefined]);
    }
  });

  Deno.test(role + " several days are left to the form", async () => {
    const result = await run(
      "Cursul Delfinii, luni și miercuri",
      patch({ name: "[T1]", day: "luni" }, { name: "[T1]", day: "luni" }),
    );
    eq(result.args, { intent: "create", name: "Delfinii" });
  });

  Deno.test(role + " only exact quotes are accepted", async () => {
    const message = "Creează cursul Delfinii, joi";
    for (
      const bad of [
        patch({ name: "[T1]" }, { name: "cursul" }),
        patch({ name: "Altceva" }, { name: "[T1]" }),
        patch({ name: "[T1]", day: "marți" }, { name: "[T1]", day: "joi" }),
        patch({ name: "[T2]" }, { name: "[T2]" }),
        patch({ name: "[T1]" }, {}),
        { ...patch({ name: "[T1]" }, { name: "[T1]" }), extra: true },
        null,
        "text",
      ]
    ) {
      const { plan } = await run(message, bad);
      eq([plan.needsInput, plan.draft], [true, undefined]);
    }
    for (
      const [text, day] of [
        ["Curs, dar nu joi", "joi"],
        ["Curs joi sau vineri", "joi"],
        ["Curs marți, nu miercuri", "miercuri"],
      ]
    ) {
      eq((await run(text, patch({ day }, { day }))).plan.needsInput, true);
    }
    eq((await run("Renunț", { kind: "cancel" })).plan.cancelled, true);
    eq((await run("Nu anula", { kind: "cancel" })).plan.cancelled, undefined);
  });
}

import { deepStrictEqual as eq, ok } from "node:assert/strict";
import {
  createStrictLunaPlan,
  type Kind,
  type LunaRequest,
} from "./luna-strict.ts";

const offer = (fields: object = {}) => ({
  status: "offer",
  kind: null,
  name: null,
  location: null,
  day: null,
  ...fields,
});
for (const role of ["CLUB", "COACH"]) {
  const run = async (message: string, answer: unknown, known?: Kind) => {
    const sent: LunaRequest[] = [];
    const plan = await createStrictLunaPlan((body) => {
      sent.push(body);
      return Promise.resolve(answer);
    }, known)({ message, locationId: null }, null, { role });
    return { plan, sent, args: plan.draft?.args };
  };

  Deno.test(role + " the request is bounded and minimal", async () => {
    const { sent } = await run("Curs de înot, luni la 17, 50 lei", offer());
    const { instructions, input, text, ...config } = sent[0];
    eq(config, {
      model: "gpt-6-luna",
      reasoning: { effort: "none" },
      store: false,
      max_output_tokens: 256,
    });
    eq([text.format.type, text.format.strict], ["json_schema", true]);
    eq(Object.keys(text.format.schema.properties), [
      "status",
      "kind",
      "name",
      "location",
      "day",
    ]);
    ok(instructions.length < 2000);
    eq(JSON.parse(input), {
      message: "Curs de înot, luni la [N1], [N2] lei",
      kind: null,
      fields: ["day"],
    });
    eq((await run("cursul și ședința ".repeat(200), offer())).sent, []);
  });

  Deno.test(role + " clear messages never reach the model", async () => {
    const clear: [string, object][] = [
      ["Cursul Delfinii la Sala Mare, luni la 17, 50 lei", {
        name: "Delfinii",
        location: "Sala Mare",
        day: "luni",
      }],
      ["Curs numit Delfinii, luni și miercuri", { name: "Delfinii" }],
      ["Curs de marți la Sala Mare", { location: "Sala Mare", day: "marți" }],
    ];
    for (const [message, args] of clear) {
      const result = await run(message, offer({ name: "Altceva" }), "course");
      eq([result.sent, result.args], [[], { intent: "create", ...args }]);
    }
  });

  Deno.test(role + " the model cannot replace a sure field", async () => {
    const message = "Curs numit Delfinii la Sala Mare, Zbrancovia, luni";
    const result = await run(
      message,
      offer({ kind: "camp", name: "[T2]", location: "[T2]", day: "joi" }),
      "course",
    );
    eq(result.sent.length, 1);
    eq(result.plan.draft, {
      tool: "save_course",
      args: {
        intent: "create",
        name: "Delfinii",
        location: "Sala Mare",
        day: "luni",
      },
    });
  });

  Deno.test(role + " only marks from the message are accepted", async () => {
    const message = "Curs, Zbrancovia, 50 lei, joi";
    for (
      const name of ["Altceva", "[T9]", "[N2]", "[T1], [N2]", "curs", "", 7]
    ) {
      eq((await run(message, offer({ name }), "course")).args, {
        intent: "create",
        day: "joi",
      });
    }
    for (const bad of [null, "text", {}, { status: "patch" }]) {
      const { plan } = await run(message, bad, "course");
      eq([plan.needsInput, plan.draft], [true, undefined]);
    }
    eq((await run(message, offer({ name: "[T1]" }), "course")).args, {
      intent: "create",
      name: "Zbrancovia",
      day: "joi",
    });
  });

  Deno.test(role + " half of a title is not accepted", async () => {
    for (
      const message of [
        "Activitatea Duminica în mișcare, la Parcul Central",
        "Activitate, Zbrancovia cu noi, vineri",
      ]
    ) {
      const { args } = await run(message, offer({ name: "[T1]" }), "activity");
      eq(args?.name, undefined, message);
    }
  });

  Deno.test(role + " a rejected or alternative day stays empty", async () => {
    for (
      const [text, day] of [
        ["Curs, dar nu joi", "joi"],
        ["Curs joi sau vineri", "joi"],
        ["Curs luni și marți", "marți"],
      ]
    ) {
      const { plan } = await run(text, offer({ day }), "course");
      eq([plan.needsInput, plan.draft], [true, undefined]);
    }
  });

  Deno.test(role + " giving up needs no model", async () => {
    const dropped = await run("Renunț", offer());
    eq([dropped.plan.cancelled, dropped.sent], [true, []]);
    const kept = await run("Nu anula", { ...offer(), status: "cancel" });
    eq(kept.plan.cancelled, undefined);
  });
}

import { deepStrictEqual as eq, ok } from "node:assert/strict";
import type { Reservation } from "../moti-guide/handler.ts";
import { createOfferHandler, type OfferDeps } from "./handler.ts";
import { MAX_REQUEST_BYTES } from "../_shared/moti-agent/luna-strict.ts";

type Row = Record<string, unknown>;
const reply = (value: unknown, usage: unknown = {
  input_tokens: 400,
  output_tokens: 40,
}) =>
  Response.json({
    status: "completed",
    usage,
    output: [{
      type: "message",
      content: [{ type: "output_text", text: JSON.stringify(value) }],
    }],
  });
const offer = (fields: Row = {}) => ({
  status: "offer",
  kind: null,
  name: null,
  location: null,
  day: null,
  ...fields,
});
const vague = "Curs de înot, Zbrancovia, luni";
const granted: Reservation = {
  status: "ok",
  callId: "call",
  month: "2026-12-01",
  usedMicroUsd: 1,
  capMicroUsd: 5_000_000,
  alert: false,
};

function setup(
  respond: () => Response | Promise<Response> = () => reply({}),
  over: Partial<OfferDeps> = {},
) {
  const sent: Row[] = [], headers: Headers[] = [], logs: Row[] = [];
  const money: [string, ...unknown[]][] = [];
  const handler = createOfferHandler({
    authenticate: () => Promise.resolve("user-1"),
    activeRole: () => Promise.resolve("COACH"),
    ownsClub: () => Promise.resolve(false),
    config: () => ({
      enabled: true,
      model: true,
      apiKey: "key",
      baseUrl: "http://ai/v1",
    }),
    reserve: (...args) => {
      money.push(["reserve", ...args]);
      return Promise.resolve(granted);
    },
    settle: (...args) => {
      money.push(["settle", ...args]);
      return Promise.resolve();
    },
    keep: (...args) => {
      money.push(["keep", ...args]);
      return Promise.resolve();
    },
    stopMonth: (...args) => {
      money.push(["stop", ...args]);
      return Promise.resolve();
    },
    fetch: (_, init) => {
      sent.push(JSON.parse(String(init?.body)));
      headers.push(new Headers(init?.headers));
      return Promise.resolve().then(respond);
    },
    log: (event) => void logs.push(event),
    timeoutMs: 50,
    ...over,
  });
  const ask = async (message: unknown, extra: Row = {}, method = "POST") => {
    const response = await handler(
      new Request("http://localhost/moti-offer", {
        method,
        ...(method === "POST"
          ? { body: JSON.stringify({ message, ...extra }) }
          : {}),
      }),
    );
    return { code: response.status, body: await response.json() as Row };
  };
  return { ask, sent, headers, logs, money };
}

Deno.test("a message with numbers fills everything except the numbers", async () => {
  const s = setup();
  const { body } = await s.ask(
    "Creează cursul Delfinii la Bazinul Dacia, luni la 17, 50 lei",
  );
  eq(body, {
    status: "proposal",
    draft: {
      kind: "course",
      name: "Delfinii",
      location: "Bazinul Dacia",
      weekday: 1,
    },
    note:
      "Am completat: numele, locul și ziua. Verifică-le și adaugă restul în formular.",
  });
  eq([s.sent, s.money], [[], []]);
});

Deno.test("only the unclear part asks the model, masked", async () => {
  const s = setup(() => reply(offer({ name: "[T1]" })));
  const { body } = await s.ask(
    "Curs de înot, Zbrancovia, la Bazinul Dacia, luni la 17, 50 lei",
  );
  eq(body.draft, {
    kind: "course",
    name: "Zbrancovia",
    location: "Bazinul Dacia",
    weekday: 1,
  });
  const [request] = s.sent;
  eq(JSON.parse(String(request.input)), {
    message: "Curs de înot, [T1], la [T2], luni la [N3], [N4] lei",
    kind: "course",
    fields: ["location", "day"],
  });
  eq(Object.keys(request).sort(), [
    "input",
    "instructions",
    "max_output_tokens",
    "model",
    "reasoning",
    "store",
    "text",
  ]);
  eq(request.store, false);
  eq([...s.headers[0].keys()].sort(), ["authorization", "content-type"]);
});

Deno.test("a camp and an activity keep their own title", async () => {
  const { ask } = setup();
  eq(
    (await ask("Tabăra Aventura la Sadova, 5-12 iulie, 1500 lei")).body.draft,
    { kind: "camp", name: "Aventura", location: "Sadova" },
  );
  eq(
    (await ask("Activitate de alergare în Pădurea Verde, sâmbătă")).body.draft,
    { kind: "activity", location: "Pădurea Verde", weekday: 6 },
  );
});

Deno.test("a number copied by the model never reaches a field", async () => {
  const s = setup(() => reply(offer({ name: "[T1] [N2]", location: "[N2]" })));
  const { body } = await s.ask("Curs de înot, Zbrancovia 50 lei");
  eq([body.status, body.draft], ["clarify", { kind: "course" }]);
  const kept = await setup().ask("Curs numit Delfinii cu 50 lei, joi");
  ok(!JSON.stringify(kept.body.draft).includes("50"));
});

Deno.test("a correction changes only its own field", async () => {
  const draft = { kind: "course", name: "Delfinii", weekday: 1 };
  const s = setup();
  eq((await s.ask("Mută pe joi", { draft })).body.draft, {
    ...draft,
    weekday: 4,
  });
  eq(s.sent, []);
  const full = setup(() => reply({ ...offer(), status: "unclear" }));
  const result = await full.ask("Zbrancovia", {
    draft: { ...draft, location: "Sala Mare", description: "Text ales" },
  });
  eq(result.body.status, "clarify");
  const all = String(full.sent[0].input);
  eq(JSON.parse(all).fields, ["name", "location", "day", "description"]);
  ok(!/Delfinii|Sala Mare|Text ales/.test(all));
});

Deno.test("without the model nothing leaves and nothing is spent", async () => {
  const config = () => ({
    enabled: true,
    model: false,
    apiKey: "",
    baseUrl: "http://ai",
  });
  const never = (): never => {
    throw Error("called");
  };
  const cases: [string, string, Row | undefined][] = [
    ["Cursul Delfinii la Bazinul Dacia, luni la 17", "proposal", {
      kind: "course",
      name: "Delfinii",
      location: "Bazinul Dacia",
      weekday: 1,
    }],
    [vague, "proposal", { kind: "course", weekday: 1 }],
    ["Curs de înot, Zbrancovia", "clarify", { kind: "course" }],
    ["Zbrancovia, luni", "clarify", undefined],
    ["Curs cu maria", "stopped", { kind: "course" }],
    ["Renunț", "cancelled", undefined],
  ];
  for (const as of [{}, { as: "club" }]) {
    for (const [message, status, draft] of cases) {
      const s = setup(never, {
        config,
        ownsClub: () => Promise.resolve(true),
        reserve: never,
        settle: never,
        keep: never,
        stopMonth: never,
      });
      const { body } = await s.ask(message, as);
      eq([body.status, body.draft], [status, draft], message);
      eq([s.sent, s.money], [[], []], message);
      ok(!JSON.stringify(s.logs).includes("Zbrancovia"));
    }
  }
});

Deno.test("answers say plainly what was filled", async () => {
  const say = async (message: string, extra: Row = {}) => {
    const { body } = await setup(() => reply(offer())).ask(message, extra);
    return body.note ?? body.reply;
  };
  eq(
    await say("Curs luni"),
    "Am completat: ziua. Verific-o și adaugă restul în formular.",
  );
  eq(
    await say("Pune joi la Sala Mare", {
      draft: { kind: "course", name: "Delfinii" },
    }),
    "Am completat: locul și ziua. Verifică-le și adaugă restul în formular.",
  );
  eq(
    await say("Curs"),
    "Nu am înțeles detaliile. Deschide formularul și completează-le acolo.",
  );
  eq(
    await say("luni"),
    "Ce vrei să adaugi: un curs, o activitate sau o tabără?",
  );
  ok(String(await say("Curs cu maria")).includes("nu l-am folosit"));
});

Deno.test("local answers never reserve and never leave", async () => {
  for (
    const [message, status] of [
      ["50 lei, 12 locuri", "form"],
      ["Cât costă cursul?", "clarify"],
      ["Mută cursul Delfinii pe joi", "clarify"],
      ["8-10 ani", "clarify"],
      ["Curs pentru copilul meu Andrei, 7 ani", "stopped"],
      ["curs de inot joi cu maria", "stopped"],
      ["maria are astm, curs joi la 17, 50 lei", "stopped"],
      ["Curs de înot, sunați la 0722 123 456", "stopped"],
      ["Curs, scrie-mi pe ana@exemplu.ro", "stopped"],
      ["Curs de înot luni, 0722123456", "stopped"],
      ["Tabără 900 lei, card 4111 1111 1111 1111", "stopped"],
      ['Curs, descriere: "Sună la 0722 123 456"', "stopped"],
      ["Curs luni la 17, locuiesc pe strada Mare 5", "stopped"],
      ["Curs de înot\nluni", "stopped"],
    ]
  ) {
    const s = setup();
    eq((await s.ask(message)).body.status, status, message);
    eq([s.sent, s.money], [[], []], message);
  }
});

Deno.test("personal data next to numbers never leaves", async () => {
  const people = [
    "Ilarion Zbranca",
    "zbranca",
    "Zsolt",
    "maria popescu",
    "ANDREI",
    "Teofanei",
  ];
  for (const person of people) {
    for (
      const text of [
        `Curs de înot luni la 17, 50 lei, cu ${person}`,
        `Curs pentru ${person}, joi la 18, 12 locuri`,
        `${person} 7 ani, curs de înot la 17`,
        `Tabără 1500 lei, ${person} 0722 123 456`,
        `Curs joi 18:00 ${person} 5010101123456`,
        `Redenumește cursul în ${person} 50 lei`,
      ]
    ) {
      const s = setup();
      await s.ask(text, { draft: { kind: "course", name: person } });
      const body = JSON.stringify(s.sent).toLowerCase();
      for (
        const part of [
          ...person.toLowerCase().split(" "),
          "0722",
          "123",
          "50101",
        ]
      ) ok(!body.includes(part), text + " -> " + body);
    }
  }
});

Deno.test("off, limits, refusals and silence give a clear answer", async () => {
  for (
    const config of [
      { enabled: false, model: true, apiKey: "key", baseUrl: "http://ai" },
      { enabled: true, model: true, apiKey: "", baseUrl: "http://ai" },
    ]
  ) {
    const s = setup(undefined, { config: () => config });
    const { code, body } = await s.ask(vague);
    eq([code, body.status, body.reason], [200, "unavailable", "off"]);
    eq([s.sent, s.money], [[], []]);
  }
  for (
    const [status, reason] of [
      ["rate_limited", "limit"],
      ["busy", "limit"],
      ["pilot_limit", "limit"],
      ["budget", "limit"],
      ["unconfirmed", "failed"],
    ] as const
  ) {
    const s = setup(undefined, { reserve: () => Promise.resolve({ status }) });
    eq((await s.ask(vague)).body.reason, reason);
    eq(s.sent, []);
  }
  for (
    const [respond, last] of [
      [() => new Response("", { status: 429 }), ["settle", "call", 0]],
      [() => new Response("", { status: 500 }), ["keep", "call"]],
      [() => Promise.reject(Error("down")), ["keep", "call"]],
      [() => new Response("text"), ["keep", "call"]],
    ] as const
  ) {
    const s = setup(respond);
    const { body } = await s.ask(vague);
    eq([body.status, body.reason], ["unavailable", "failed"]);
    ok(String(body.reply).includes("formularul"));
    eq(s.money.at(-1), last);
  }
  const silent = setup(undefined, {
    fetch: (_, init) =>
      new Promise((_resolve, reject) => {
        const timer = setTimeout(() => {}, 1_000);
        init?.signal?.addEventListener("abort", () => {
          clearTimeout(timer);
          reject(Error("late"));
        });
      }),
  });
  eq((await silent.ask(vague)).body.reason, "failed");
  eq(silent.money.at(-1), ["keep", "call"]);
});

Deno.test("the budget is reserved before and settled after the call", async () => {
  const s = setup();
  await s.ask(vague);
  eq(s.money.map(([name]) => name), ["reserve", "settle"]);
  const [, user, reserved] = s.money[0], [, , actual] = s.money[1];
  eq(user, "user-1");
  ok(Number(reserved) >= Number(actual));
  ok(Number(reserved) <= Math.ceil((MAX_REQUEST_BYTES + 200) * 0.125 + 128));
  const over = setup(
    () => reply({}, { input_tokens: 90_000, output_tokens: 256 }),
    { settle: () => Promise.reject(Error("down")) },
  );
  await over.ask(vague);
  eq(over.money.at(-1), ["stop", "2026-12-01"]);
  eq((await over.ask(vague)).body.reason, "limit");
  eq(over.sent.length, 1);
});

Deno.test("only organizers with the right account are served", async () => {
  const code = async (over: Partial<OfferDeps>, extra: Row = {}) => {
    const s = setup(undefined, over);
    const result = await s.ask(vague, extra);
    if (result.code !== 200) eq([s.sent, s.money], [[], []]);
    return result.code;
  };
  eq(await code({ authenticate: () => Promise.resolve(null) }), 401);
  for (const role of ["PARENT", "ADMIN", null]) {
    eq(await code({ activeRole: () => Promise.resolve(role) }), 403);
  }
  eq(await code({ activeRole: () => Promise.resolve("CLUB") }), 200);
  eq(await code({}, { as: "club" }), 403);
  eq(
    await code({ ownsClub: () => Promise.resolve(true) }, { as: "club" }),
    200,
  );
  eq((await setup().ask("x", {}, "GET")).code, 405);
});

Deno.test("foreign or malformed input is refused", async () => {
  for (
    const [message, extra] of [
      ["", {}],
      [7, {}],
      ["a".repeat(2_001), {}],
      ["Curs", { accountId: "other" }],
      ["Curs", { draft: {} }],
      ["Curs", { draft: { kind: "competition" } }],
      ["Curs", { draft: { kind: "course", price: 50 } }],
      ["Curs", { draft: { kind: "course", locationId: "x" } }],
      ["Curs", { draft: { kind: "course", weekday: 8 } }],
      ["Curs", { draft: { kind: "course", name: "a".repeat(121) } }],
      ["Curs", { draft: { kind: "__proto__" } }],
    ] as [unknown, Row][]
  ) {
    const s = setup();
    eq((await s.ask(message, extra)).code, 400);
    eq([s.sent, s.money], [[], []]);
  }
});

Deno.test("logs hold outcomes, never text", async () => {
  const s = setup(() => reply(offer()));
  await s.ask("Creează cursul Delfinii, joi");
  await s.ask("Curs cu maria");
  eq(s.logs, [
    { event: "moti_offer", outcome: "proposal", role: "COACH" },
    { event: "moti_offer", outcome: "stopped", role: "COACH" },
  ]);
});

Deno.test("the function only checks the account and the budget", async () => {
  const source = await Deno.readTextFile(new URL("index.ts", import.meta.url));
  eq([...source.matchAll(/\.rpc\("(\w+)"/g)].map((m) => m[1]).sort(), [
    "moti_keep_call",
    "moti_reserve",
    "moti_settle",
    "moti_stop_month",
  ]);
  eq([...source.matchAll(/\.from\("(\w+)"/g)].map((m) => m[1]), ["clubs"]);
  ok(!/\.(?:insert|update|upsert|delete)\(/.test(source));
  ok(source.includes('Deno.env.get("MOTI_OFFER_ENABLED") === "true"'));
  ok(source.includes('Deno.env.get("MOTI_OFFER_MODEL_ENABLED") === "true"'));
  ok(!source.includes("MOTI_AI_ENABLED"));
  const guide = await Deno.readTextFile(
    new URL("../moti-guide/index.ts", import.meta.url),
  );
  ok(guide.includes('Deno.env.get("MOTI_AI_ENABLED") === "true"'));
  ok(!guide.includes("MOTI_OFFER_ENABLED"));
});

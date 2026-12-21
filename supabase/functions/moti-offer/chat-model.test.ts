import { deepStrictEqual as eq, ok } from "node:assert/strict";
import type { Reservation } from "../moti-guide/handler.ts";
import { createOfferHandler, type OfferDeps } from "./handler.ts";
import { reservationMicroUsd } from "./model.ts";
import {
  buildLunaChatRequest,
  CHAT_MAX_OUTPUT_TOKENS,
  CHAT_MAX_REQUEST_BYTES,
} from "../_shared/moti-agent/luna-chat.ts";
import { allowModelConfirm } from "../_shared/moti-agent/chat-intents.ts";
import { MAX_RESERVATION_MICRO_USD } from "../moti-guide/model.ts";

type Row = Record<string, unknown>;
const reply = (value: unknown, usage: unknown = {
  input_tokens: 600,
  output_tokens: 80,
}) =>
  Response.json({
    status: "completed",
    usage,
    output: [{
      type: "message",
      content: [{ type: "output_text", text: JSON.stringify(value) }],
    }],
  });

const modelChat = (over: Row = {}) => ({
  intent: "clarify",
  confirmAction: null,
  kind: null,
  name: null,
  location: null,
  sport: null,
  weekday: null,
  priceTag: null,
  adultPriceTag: null,
  capacityTag: null,
  ageFromTag: null,
  ageToTag: null,
  startDateTag: null,
  endDateTag: null,
  startTimeTag: null,
  endTimeTag: null,
  freeTarget: null,
  wantsCoach: false,
  ...over,
});

const granted: Reservation = {
  status: "ok",
  callId: "call",
  month: "2026-12-01",
  usedMicroUsd: 1,
  capMicroUsd: 5_000_000,
  alert: false,
};

function setup(
  respond: () => Response | Promise<Response> = () => reply(modelChat()),
  over: Partial<OfferDeps> = {},
) {
  const sent: Row[] = [];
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
      return Promise.resolve().then(respond);
    },
    log: () => {},
    timeoutMs: 50,
    ...over,
  });
  const chat = async (message: unknown, extra: Row = {}) => {
    const response = await handler(
      new Request("http://localhost/moti-offer", {
        method: "POST",
        body: JSON.stringify({
          mode: "chat",
          phase: "collecting",
          message,
          ...extra,
        }),
      }),
    );
    return { code: response.status, body: await response.json() as Row };
  };
  return { chat, sent, money };
}

Deno.test("model uses strict GPT-6 Luna schema, restores [N..] tags, and blocks hallucinated numbers or unsafe confirms", async () => {
  const s = setup(() =>
    reply(modelChat({ intent: "update", priceTag: "[N1],[N2]" }))
  );
  const dec = await s.chat("Schimbă-l la 29,90", {
    draft: { kind: "course", name: "Delfinii" },
  });
  eq(dec.body.draft, { kind: "course", name: "Delfinii", price: 29.9 });
  const req = s.sent[0];
  eq(req.model, "gpt-6-luna");
  eq(req.store, false);
  eq(req.reasoning, { effort: "none" });
  eq(req.max_output_tokens, CHAT_MAX_OUTPUT_TOKENS);
  eq((req.text as { format: { strict: boolean } }).format.strict, true);

  const capSrv = setup(() =>
    reply(modelChat({ intent: "update", capacityTag: "[N1]" }))
  );
  eq(
    (await capSrv.chat("sunt 15", {
      draft: { kind: "course", name: "Delfinii" },
    })).body.draft,
    { kind: "course", name: "Delfinii", capacity: 15 },
  );

  const fusedSrv = setup(() =>
    reply(modelChat({ intent: "update", capacityTag: "[T1]" }))
  );
  eq(
    (await fusedSrv.chat("ne strângem 15", {
      draft: { kind: "course", name: "Delfinii" },
    })).body.status,
    "clarify",
  );
  ok(!JSON.stringify(fusedSrv.sent[0]).includes("strângem"));
  ok(!JSON.stringify(fusedSrv.sent[0]).includes("15"));

  const hallucinated = setup(() =>
    reply(
      modelChat({
        intent: "update",
        priceTag: "999",
        capacityTag: "[N99]",
        name: "[N1]",
      }),
    )
  );
  eq(
    (await hallucinated.chat("sunt 15", {
      draft: { kind: "course", name: "Delfinii" },
    })).body.status,
    "clarify",
  );

  const unsafeConfirm = setup(() =>
    reply(modelChat({ intent: "confirm", confirmAction: "publish" }))
  );
  eq(
    (await unsafeConfirm.chat("merge așa cum arată", {
      phase: "ready_camp",
      draft: { kind: "camp" },
      hasPhoto: true,
    })).body.status,
    "clarify",
  );

  const modelHelp = setup(() => reply(modelChat({ intent: "help" })));
  eq((await modelHelp.chat("Îmi zici unde găsesc facturile?")).body.status, "help");
});

Deno.test("chat mode budget math fits reservation and pilot caps safely", () => {
  const biggest = buildLunaChatRequest({
    message: "a".repeat(2_000),
    phase: "collecting",
    kind: "course",
    hasPhoto: false,
    role: "CLUB",
    fields: ["name", "location", "description", "rules", "coach"],
  });
  const bytes = new TextEncoder().encode(JSON.stringify(biggest)).length;
  ok(bytes <= CHAT_MAX_REQUEST_BYTES);
  const reserved = reservationMicroUsd(biggest);
  ok(reserved <= MAX_RESERVATION_MICRO_USD);
  ok(reserved * 40 <= 260_000);
});

Deno.test("chat mode validates input bounds strictly and allows 8000-char rules payload", async () => {
  const rawHandler = createOfferHandler({
    authenticate: () => Promise.resolve("user-1"),
    activeRole: () => Promise.resolve("COACH"),
    ownsClub: () => Promise.resolve(false),
    config: () => ({
      enabled: true,
      model: false,
      apiKey: "",
      baseUrl: "http://ai",
    }),
    reserve: () => Promise.resolve(granted),
    settle: () => Promise.resolve(),
    keep: () => Promise.resolve(),
    stopMonth: () => Promise.resolve(),
    fetch: () => Promise.reject(Error("unexpected")),
    log: () => {},
  });
  for (
    const payload of [
      { mode: "chat" },
      { mode: "chat", phase: "other", message: "test" },
      { mode: "chat", phase: "collecting", message: "test", hasPhoto: "yes" },
      { mode: "other", message: "test" },
      { phase: "collecting", message: "test" },
      { mode: "chat", phase: "collecting", message: "test", draft: { hero: "x" } },
      { mode: "chat", phase: "collecting", message: "test", draft: { price: -1 } },
      { mode: "chat", phase: "collecting", message: "test", draft: { price: 10.123 } },
      {
        mode: "chat",
        phase: "collecting",
        message: "test",
        draft: { ageFrom: 14, ageTo: 7 },
      },
      {
        mode: "chat",
        phase: "collecting",
        message: "test",
        draft: { startDate: "2030-02-31" },
      },
    ]
  ) {
    const response: Response = await rawHandler(
      new Request("http://localhost/moti-offer", {
        method: "POST",
        body: JSON.stringify(payload),
      }),
    );
    eq(response.status, 400, JSON.stringify(payload));
  }
  const bigRules = "ă".repeat(8_000);
  const bigRes = await setup().chat("Preț: 500 lei", {
    draft: { kind: "camp", rules: bigRules },
  });
  eq(bigRes.code, 200);
  eq((bigRes.body.draft as Row).rules, bigRules);
});

Deno.test("chat mode respects off switch, budget limits, provider failures, and offline mode", async () => {
  const off = setup(undefined, {
    config: () => ({
      enabled: false,
      model: true,
      apiKey: "key",
      baseUrl: "http://ai/v1",
    }),
  });
  eq((await off.chat("sunt 15")).body.reason, "off");
  eq([off.sent, off.money], [[], []]);

  const limited = setup(undefined, {
    reserve: () => Promise.resolve({ status: "pilot_limit" }),
  });
  eq((await limited.chat("sunt 15")).body.reason, "limit");
  eq(limited.sent, []);

  const down = setup(() => new Response("", { status: 500 }));
  const downRes = await down.chat("sunt 15");
  eq([downRes.body.status, downRes.body.reason], ["unavailable", "failed"]);
  eq(down.money.at(-1), ["keep", "call"]);

  const offline = setup(
    () => Promise.reject(Error("never")),
    {
      config: () => ({
        enabled: true,
        model: false,
        apiKey: "",
        baseUrl: "http://ai/v1",
      }),
    },
  );
  const offRes = await offline.chat(
    "Curs de înot „Delfinii”, la Sala Mare, joi 17:00-18:00, 12 locuri, 50 lei",
  );
  eq(offRes.body.status, "proposal");
  eq([offline.sent, offline.money], [[], []]);
});

Deno.test("model confirmation rejects noun publicarea and non-confirming create phrases", async () => {
  for (
    const [action, phase, msg] of [
      ["publish", "ready_camp", "am citit despre publicarea taberei"],
      ["publish", "ready_camp", "hai sa vedem publicarea"],
      ["create", "ready_draft", "creeaza o copie"],
    ] as const
  ) {
    eq(allowModelConfirm(msg, phase, true, action).ok, false, msg);
    const blocked = setup(() =>
      reply(modelChat({ intent: "confirm", confirmAction: action }))
    );
    const res = await blocked.chat(msg, {
      phase,
      draft: {
        kind: phase === "ready_camp" ? "camp" : "course",
        name: "Delfinii",
      },
      ...(phase === "ready_camp" ? { hasPhoto: true } : {}),
    });
    ok(res.body.status !== "confirm", msg);
    if (msg !== "am citit despre publicarea taberei") {
      eq(res.body.status, "clarify", msg);
    }
  }
});

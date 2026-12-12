import {
  assert,
  assertEquals,
} from "https://deno.land/std@0.177.0/testing/asserts.ts";
import { createMotiHandler, type MotiDeps, type Reservation } from "./handler.ts";
import {
  buildModelRequest,
  type GuideForModel,
  MAX_OUTPUT_TOKENS,
  MAX_REQUEST_BYTES,
  MAX_RESERVATION_MICRO_USD,
  readChoice,
  requestBytes,
  reservationMicroUsd,
  usageMicroUsd,
} from "./model.ts";
import { guidesForRole } from "../_shared/moti/catalog.ts";

const clubGuides: GuideForModel[] = [
  {
    id: "club-location-new",
    title: "Adaugă o locație",
    phrases: ["unde pun piscina noua", "locatie noua"],
    screens: ["club.locations"],
  },
  {
    id: "club-course-new",
    title: "Creează un curs",
    phrases: ["curs nou"],
    screens: ["club.courses"],
  },
];
const coachGuides: GuideForModel[] = [
  {
    id: "coach-course-new",
    title: "Creează un curs",
    phrases: ["curs nou"],
    screens: ["coach.courses"],
  },
];

type Call = { url: string; body: Record<string, unknown>; auth: string | null };

function modelAnswer(text: string, usage = { input_tokens: 900, output_tokens: 12 }) {
  return new Response(
    JSON.stringify({
      status: "completed",
      output: [{ type: "message", content: [{ type: "output_text", text }] }],
      usage,
    }),
    { status: 200, headers: { "Content-Type": "application/json" } },
  );
}

function setup(overrides: Partial<MotiDeps> & { role?: string | null; reply?: () => Response | Promise<Response> } = {}) {
  const calls: Call[] = [];
  const logs: Record<string, unknown>[] = [];
  const reserves: number[] = [];
  const settles: [string, number, number][] = [];
  const deps: MotiDeps = {
    authenticate: (req) => Promise.resolve(req.headers.get("Authorization") ? "user-1" : null),
    activeRole: () => Promise.resolve(overrides.role === undefined ? "CLUB" : overrides.role),
    isScreen: (key) => ["club.locations", "club.courses", "coach.courses", "other"].includes(key),
    guidesForRole: (role) => role === "CLUB" ? clubGuides : coachGuides,
    looksSensitive: (text) => /\d{13}|@/.test(text),
    config: () => ({ enabled: true, apiKey: "test-key", baseUrl: "https://model.test/v1/" }),
    reserve: (_user, amount) => {
      reserves.push(amount);
      return Promise.resolve({
        status: "ok",
        month: "2026-12-01",
        usedMicroUsd: amount,
        capMicroUsd: 5_000_000,
        alert: false,
      } as Reservation);
    },
    settle: (month, reserved, actual) => {
      settles.push([month, reserved, actual]);
      return Promise.resolve();
    },
    fetch: async (input, init) => {
      calls.push({
        url: String(input),
        body: JSON.parse(String(init?.body)),
        auth: new Headers(init?.headers).get("Authorization"),
      });
      return overrides.reply
        ? await overrides.reply()
        : modelAnswer(JSON.stringify({ status: "match", guideId: "club-location-new" }));
    },
    log: (event) => logs.push(event),
    ...overrides,
  };
  return { handler: createMotiHandler(deps), calls, logs, reserves, settles };
}

function post(body: unknown, auth = true) {
  return new Request("https://example.test/moti-guide", {
    method: "POST",
    headers: auth ? { Authorization: "Bearer token" } : {},
    body: typeof body === "string" ? body : JSON.stringify(body),
  });
}

const question = { question: "Unde pun piscina nouă?", screen: "club.locations" };

Deno.test("a club question gets the chosen guide and the reservation is settled with the real usage", async () => {
  const { handler, calls, reserves, settles, logs } = setup();
  const response = await handler(post(question));
  assertEquals(response.status, 200);
  assertEquals(await response.json(), { status: "match", guideId: "club-location-new" });
  assertEquals(calls.length, 1);
  assertEquals(calls[0].url, "https://model.test/v1/responses");
  assertEquals(calls[0].auth, "Bearer test-key");
  assertEquals(settles, [["2026-12-01", reserves[0], usageMicroUsd({ inputTokens: 900, outputTokens: 12 })]]);
  assertEquals(logs, [{ event: "moti_guide", outcome: "match", role: "CLUB" }]);
});

Deno.test("the model request carries only the question, the screen and the role's guides", async () => {
  const { handler, calls } = setup();
  await handler(post(question));
  const body = calls[0].body;
  assertEquals(body.model, "gpt-6-luna");
  assertEquals(body.reasoning, { effort: "none" });
  assertEquals(body.store, false);
  assertEquals(body.max_output_tokens, MAX_OUTPUT_TOKENS);
  assertEquals(Object.keys(body).sort(), ["input", "instructions", "max_output_tokens", "model", "reasoning", "store", "text"]);
  assertEquals(JSON.parse(String(body.input)), {
    screen: "club.locations",
    question: "Unde pun piscina nouă?",
    guides: [
      { id: "club-location-new", title: "Adaugă o locație", phrases: ["unde pun piscina noua", "locatie noua"], onScreen: true },
      { id: "club-course-new", title: "Creează un curs", phrases: ["curs nou"], onScreen: false },
    ],
  });
  const format = (body.text as { format: { strict: boolean; schema: { properties: { guideId: { enum: string[] } } } } }).format;
  assertEquals(format.strict, true);
  assertEquals(format.schema.properties.guideId.enum, ["club-location-new", "club-course-new", ""]);
  assert(!JSON.stringify(body).includes("user-1"));
  assert(!JSON.stringify(body).includes("coach-course-new"));
});

Deno.test("a coach only gets the coach guides", async () => {
  const { handler, calls } = setup({
    role: "COACH",
    reply: () => modelAnswer(JSON.stringify({ status: "match", guideId: "coach-course-new" })),
  });
  const response = await handler(post({ question: "Cum fac un curs nou?", screen: "coach.courses" }));
  assertEquals(await response.json(), { status: "match", guideId: "coach-course-new" });
  assert(!String(calls[0].body.input).includes("club-"));
});

Deno.test("an id outside the role's guides becomes none", async () => {
  const { handler } = setup({
    role: "COACH",
    reply: () => modelAnswer(JSON.stringify({ status: "match", guideId: "club-location-new" })),
  });
  const response = await handler(post({ question: "Locație nouă", screen: "coach.courses" }));
  assertEquals(await response.json(), { status: "none" });
});

Deno.test("clarify and none pass through without a guide id", async () => {
  for (const status of ["clarify", "none"]) {
    const { handler } = setup({ reply: () => modelAnswer(JSON.stringify({ status, guideId: "" })) });
    const response = await handler(post(question));
    assertEquals(await response.json(), { status });
  }
});

Deno.test("parents, admins, inactive accounts and anonymous callers never reach the model", async () => {
  for (const role of ["PARENT", "ADMIN", null]) {
    const { handler, calls, reserves } = setup({ role });
    const response = await handler(post(question));
    assertEquals(response.status, 403);
    assertEquals(await response.json(), { error: "forbidden" });
    assertEquals(calls.length + reserves.length, 0);
  }
  const anonymous = setup();
  const response = await anonymous.handler(post(question, false));
  assertEquals(response.status, 401);
  assertEquals(anonymous.calls.length, 0);
});

Deno.test("only POST is accepted", async () => {
  const { handler } = setup();
  const response = await handler(new Request("https://example.test/moti-guide", { headers: { Authorization: "Bearer token" } }));
  assertEquals(response.status, 405);
});

Deno.test("invalid input is refused with 400 before any reservation", async () => {
  const cases: unknown[] = [
    "not json",
    [],
    { question: "Unde?" },
    { question: "Unde?", screen: "club.locations", courseId: "abc" },
    { question: "   ", screen: "club.locations" },
    { question: "x".repeat(301), screen: "club.locations" },
    { question: "Unde?", screen: "club.payments.secret" },
    { question: 5, screen: "club.locations" },
    { question: "Unde?", screen: "other", padding: "y".repeat(5000) },
  ];
  for (const body of cases) {
    const { handler, reserves, calls } = setup();
    const response = await handler(post(body));
    assertEquals(response.status, 400, JSON.stringify(body).slice(0, 60));
    assertEquals(reserves.length + calls.length, 0);
  }
  const { handler } = setup();
  const ok = await handler(post({ question: `  ${"x".repeat(300)}  `, screen: "other" }));
  assertEquals(ok.status, 200);
});

Deno.test("sensitive text is answered locally and never sent", async () => {
  const { handler, calls, reserves } = setup();
  const response = await handler(post({ question: "CNP-ul copilului e 5010101123456", screen: "other" }));
  assertEquals(await response.json(), { status: "sensitive" });
  assertEquals(calls.length + reserves.length, 0);
});

Deno.test("AI is off unless it is enabled and has a key", async () => {
  for (const config of [
    { enabled: false, apiKey: "k", baseUrl: "https://model.test" },
    { enabled: true, apiKey: "", baseUrl: "https://model.test" },
  ]) {
    const { handler, calls, reserves } = setup({ config: () => config });
    const response = await handler(post(question));
    assertEquals(await response.json(), { status: "unavailable" });
    assertEquals(calls.length + reserves.length, 0);
  }
});

Deno.test("cap and rate limit answer unavailable without calling the model", async () => {
  for (const status of ["budget", "rate_limited"] as const) {
    const { handler, calls, logs } = setup({ reserve: () => Promise.resolve({ status }) });
    const response = await handler(post(question));
    assertEquals(await response.json(), { status: "unavailable" });
    assertEquals(calls.length, 0);
    assertEquals(logs, [{ event: "moti_guide", outcome: status, role: "CLUB" }]);
  }
  const failing = setup({ reserve: () => Promise.reject(new Error("db down")) });
  assertEquals(await (await failing.handler(post(question))).json(), { status: "unavailable" });
  assertEquals(failing.calls.length, 0);
});

Deno.test("the 80 percent alert is logged with numbers only", async () => {
  const { handler, logs } = setup({
    reserve: () => Promise.resolve({ status: "ok", month: "2026-12-01", usedMicroUsd: 4_000_100, capMicroUsd: 5_000_000, alert: true }),
  });
  await handler(post(question));
  assertEquals(logs[0], { event: "moti_budget_alert", month: "2026-12-01", usedMicroUsd: 4_000_100, capMicroUsd: 5_000_000 });
  assert(!JSON.stringify(logs).includes("piscina"));
});

Deno.test("a refused provider call releases the reservation", async () => {
  for (const status of [400, 401, 429]) {
    const { handler, settles, reserves } = setup({ reply: () => new Response("{}", { status }) });
    assertEquals(await (await handler(post(question))).json(), { status: "unavailable" });
    assertEquals(settles, [["2026-12-01", reserves[0], 0]]);
  }
});

Deno.test("an unknown provider outcome keeps the whole reservation", async () => {
  const replies = [
    () => new Response("{}", { status: 500 }),
    () => new Response("not json", { status: 200 }),
    () => Promise.reject(new TypeError("network")),
    () => new Promise<Response>(() => {}),
  ];
  for (const reply of replies) {
    const { handler, settles } = setup({
      timeoutMs: 50,
      reply,
      fetch: (_input, init) =>
        new Promise<Response>((resolve, reject) => {
          init?.signal?.addEventListener("abort", () => reject(init.signal?.reason));
          Promise.resolve().then(reply).then(resolve, reject);
        }),
    });
    assertEquals(await (await handler(post(question))).json(), { status: "unavailable" });
    assertEquals(settles, []);
  }
});

Deno.test("an unreadable answer with usage is settled and answers unavailable", async () => {
  const { handler, settles } = setup({ reply: () => modelAnswer("not json", { input_tokens: 10, output_tokens: 2 }) });
  assertEquals(await (await handler(post(question))).json(), { status: "unavailable" });
  assertEquals(settles.length, 1);
  assertEquals(settles[0][2], 3);
});

Deno.test("a failed settlement keeps the answer and is logged", async () => {
  const { handler, logs } = setup({ settle: () => Promise.reject(new Error("db")) });
  assertEquals(await (await handler(post(question))).json(), { status: "match", guideId: "club-location-new" });
  assert(logs.some((event) => event.outcome === "settle_failed"));
});

Deno.test("the reservation bounds the real cost of any request", () => {
  const body = buildModelRequest("ș".repeat(300), "club.locations", clubGuides);
  const bytes = requestBytes(body);
  const reserved = reservationMicroUsd(bytes);
  const worstCase = usageMicroUsd({ inputTokens: bytes + 200, outputTokens: MAX_OUTPUT_TOKENS });
  assert(reserved >= worstCase);
  assertEquals(reservationMicroUsd(1500 - 200), Math.ceil((1500 * 125 + 64 * 500) / 1000));
  assertEquals(usageMicroUsd({ inputTokens: 1500, outputTokens: 200 }), 288);
});

Deno.test("only completed answers in the schema are read", () => {
  const ids = new Set(["a"]);
  const payload = (status: string, text: string) => ({ status, output: [{ type: "message", content: [{ type: "output_text", text }] }] });
  assertEquals(readChoice(payload("completed", '{"status":"match","guideId":"a"}'), ids), { status: "match", guideId: "a" });
  assertEquals(readChoice(payload("incomplete", '{"status":"match","guideId":"a"}'), ids), null);
  assertEquals(readChoice(payload("completed", '{"status":"open","guideId":"a"}'), ids), null);
  assertEquals(readChoice({ status: "completed", output: [{ type: "message", content: [{ type: "refusal", refusal: "no" }] }] }, ids), null);
});

Deno.test("the shared catalog fits the limits and its steps, answers and paths never reach the model", () => {
  for (const role of ["COACH", "CLUB"] as const) {
    const guides = guidesForRole(role);
    assert(guides.length > 0);
    assertEquals(new Set(guides.map((guide) => guide.id)).size, guides.length);
    const body = buildModelRequest("ș".repeat(300), "locations", guides);
    const bytes = requestBytes(body);
    assert(bytes < MAX_REQUEST_BYTES, String(bytes));
    assert(reservationMicroUsd(bytes) < MAX_RESERVATION_MICRO_USD);
    const sent = JSON.stringify(body);
    for (const guide of guides) {
      assert(!sent.includes(JSON.stringify(guide.destination.path)), guide.id);
      assert(!sent.includes(JSON.stringify(guide.answer)), guide.id);
      for (const step of guide.steps) assert(!sent.includes(JSON.stringify(step)), guide.id);
    }
  }
});

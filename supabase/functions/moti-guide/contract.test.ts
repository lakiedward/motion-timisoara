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
  readUsage,
  requestBytes,
  reservationMicroUsd,
  usageMicroUsd,
} from "./model.ts";
import { guidesForRole, MOTI_GUIDES } from "../_shared/moti/catalog.ts";
import {
  campDepositGuides,
  campInstallmentGuides,
  cashConfirmGuides,
} from "../_shared/moti/guides-deposit.ts";
import { CAMP_DEPOSIT_LAUNCHED } from "../_shared/camp-deposit-launch.ts";
import { isSensitiveQuestion } from "./person.ts";

Deno.test("camp-rules covers both organizer roles", () => {
  for (const role of ["COACH", "CLUB"] as const) {
    const guide = guidesForRole(role).find((g) => g.id.endsWith(".camp-rules"));
    assert(guide);
    const steps = guide.steps.join(" ");
    assert(steps.includes("Alege fișierul"));
    assert(steps.includes("Citește textul"));
    assert(steps.includes("Deschide fișierul"));
    assert(steps.includes("Fără text și fără fișier"));
    assert(steps.includes("confirmă gratuitatea"));
    assert(steps.includes("bifează din nou"));
  }
});

const depositGuides = (launched: boolean) => [
  ...campDepositGuides(launched),
  ...campInstallmentGuides(launched),
  ...cashConfirmGuides(launched),
];

Deno.test("Before launch the guides say deposits are unavailable and name no hidden control", () => {
  for (const role of ["COACH", "CLUB"] as const) {
    const guides = depositGuides(false).filter((g) => g.roles.includes(role));
    assertEquals(guides.length, 3);
    for (const guide of guides) {
      const text = [guide.answer, ...guide.steps].join(" ");
      if (!guide.id.endsWith(".cash-confirm")) {
        assert(guide.answer.includes("nu este disponibil încă"));
        assertEquals(guide.screens, []);
      }
      assert(
        !/„[^”]*(?:avans|Sumă fixă|Procent|Confirmă restul|Rest)[^”]*”/i.test(text),
      );
    }
  }
});

Deno.test("The catalog follows the deposit launch switch", () => {
  for (const expected of depositGuides(CAMP_DEPOSIT_LAUNCHED)) {
    assertEquals(MOTI_GUIDES.find((g) => g.id === expected.id), expected);
  }
  if (!CAMP_DEPOSIT_LAUNCHED) {
    for (const guide of MOTI_GUIDES) {
      if (/\.camp-(?:deposit|installments)$/.test(guide.id)) continue;
      assert(!/\bavans(?:ul|ului)?\b/i.test([guide.answer, ...guide.steps].join(" ")), guide.id);
    }
  }
});

Deno.test("Camp deposits separate setup, cash installments and full payment", () => {
  for (const role of ["COACH", "CLUB"] as const) {
    const guide = (key: string) =>
      depositGuides(true).find((g) => g.roles.includes(role) && g.id.endsWith("." + key));
    const setup = guide("camp-deposit")?.steps.join(" ") ?? "";
    assert(setup.includes("„Editează tabăra”") && setup.includes("„Categorii și costuri”"));
    assert(setup.includes("adult, la tariful propriu"));
    assert(setup.includes("o sumă pozitivă în numerar"));
    assert(setup.includes("debifează participanții cu avans"));
    assert(setup.includes("„Modifică selecția” duce la prima bifă „Cu avans”, fără să o schimbe"));
    assert(setup.includes("Participanții gratuiți nu plătesc avans"));
    assert(guide("camp-deposit")?.answer.includes("doar cash"));
    assert(guide("camp-installments")?.answer.includes("Confirmă avansul"));
    assert(guide("camp-installments")?.answer.includes("Confirmă restul"));
    const steps = guide("camp-installments")?.steps.join(" ") ?? "";
    assert(steps.includes("Confirmă avansul · [sumă]"));
    assert(steps.includes("Confirmă restul · [sumă]"));
    assert(setup.includes("Locul este rezervat. Plătește avansul în numerar organizatorului."));
    assert(steps.includes("Locul se rezervă la înscriere."));
    assert(steps.includes("Avans confirmat. Locul rămâne rezervat. Confirmă restul după ce îl primești."));
    for (const text of [setup, steps]) {
      assert(text.includes("Înscrierea devine activă după confirmarea plății integrale."));
    }
    assert(guide("cash-confirm")?.answer.includes("pentru plata integrală"));
  }
});

const clubGuides: GuideForModel[] = [
  {
    id: "club-location-new",
    title: "Adaugă o locație",
    phrases: ["unde pun piscina noua", "locatie noua"],
    screens: ["locations"],
  },
  {
    id: "club-course-new",
    title: "Creează un curs",
    phrases: ["curs nou"],
    screens: ["courses"],
  },
];
const coachGuides: GuideForModel[] = [
  {
    id: "coach-course-new",
    title: "Creează un curs",
    phrases: ["curs nou"],
    screens: ["courses"],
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
  const settles: [string, number][] = [];
  const keeps: string[] = [];
  const stops: string[] = [];
  const deps: MotiDeps = {
    authenticate: (req) => Promise.resolve(req.headers.get("Authorization") ? "user-1" : null),
    activeRole: () => Promise.resolve(overrides.role === undefined ? "CLUB" : overrides.role),
    ownsClub: () => Promise.resolve(false),
    isScreen: (key) => ["locations", "courses", "other"].includes(key),
    guidesForRole: (role) => role === "CLUB" ? clubGuides : coachGuides,
    looksSensitive: (text) => /\d{13}|@/.test(text),
    config: () => ({ enabled: true, apiKey: "test-key", baseUrl: "https://model.test/v1/" }),
    reserve: (_user, amount) => {
      reserves.push(amount);
      return Promise.resolve({
        status: "ok",
        callId: "call-1",
        month: "2026-12-01",
        usedMicroUsd: amount,
        capMicroUsd: 5_000_000,
        alert: false,
      } as Reservation);
    },
    settle: (callId, actual) => {
      settles.push([callId, actual]);
      return Promise.resolve();
    },
    keep: (callId) => {
      keeps.push(callId);
      return Promise.resolve();
    },
    stopMonth: (month) => {
      stops.push(month);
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
  return { handler: createMotiHandler(deps), calls, logs, reserves, settles, keeps, stops };
}

function post(body: unknown, auth = true) {
  return new Request("https://example.test/moti-guide", {
    method: "POST",
    headers: auth ? { Authorization: "Bearer token" } : {},
    body: typeof body === "string" ? body : JSON.stringify(body),
  });
}

const question = { question: "Unde pun piscina nouă?", screen: "locations" };

Deno.test("a club question gets the chosen guide and the reservation is settled with the real usage", async () => {
  const { handler, calls, reserves, settles, logs } = setup();
  const response = await handler(post(question));
  assertEquals(response.status, 200);
  assertEquals(await response.json(), { status: "match", guideId: "club-location-new" });
  assertEquals(calls.length, 1);
  assertEquals(calls[0].url, "https://model.test/v1/responses");
  assertEquals(calls[0].auth, "Bearer test-key");
  assert(reserves[0] > 119);
  assertEquals(settles, [["call-1", 119]]);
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
    screen: "locations",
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
  const response = await handler(post({ question: "Cum fac un curs nou?", screen: "courses" }));
  assertEquals(await response.json(), { status: "match", guideId: "coach-course-new" });
  assert(!String(calls[0].body.input).includes("club-"));
});

Deno.test("an id outside the role's guides becomes none", async () => {
  const { handler } = setup({
    role: "COACH",
    reply: () => modelAnswer(JSON.stringify({ status: "match", guideId: "club-location-new" })),
  });
  const response = await handler(post({ question: "Locație nouă", screen: "courses" }));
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
    { question: "Unde?", screen: "locations", courseId: "abc" },
    { question: "   ", screen: "locations" },
    { question: "x".repeat(301), screen: "locations" },
    { question: "Unde?", screen: "club.payments.secret" },
    { question: 5, screen: "locations" },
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
  for (const status of ["budget", "rate_limited", "pilot_limit", "busy", "unconfirmed"] as const) {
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
    reserve: () => Promise.resolve({ status: "ok", callId: "call-1", month: "2026-12-01", usedMicroUsd: 4_000_100, capMicroUsd: 5_000_000, alert: true }),
  });
  await handler(post(question));
  assertEquals(logs[0], { event: "moti_budget_alert", month: "2026-12-01", usedMicroUsd: 4_000_100, capMicroUsd: 5_000_000 });
  assert(!JSON.stringify(logs).includes("piscina"));
});

Deno.test("a refused provider call releases the reservation", async () => {
  for (const status of [400, 401, 429]) {
    const { handler, settles, keeps } = setup({ reply: () => new Response("{}", { status }) });
    assertEquals(await (await handler(post(question))).json(), { status: "unavailable" });
    assertEquals(settles, [["call-1", 0]]);
    assertEquals(keeps, []);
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
    const { handler, settles, keeps } = setup({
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
    assertEquals(keeps, ["call-1"]);
  }
});

Deno.test("an unreadable answer with usage is settled and answers unavailable", async () => {
  const { handler, settles } = setup({ reply: () => modelAnswer("not json", { input_tokens: 10, output_tokens: 2 }) });
  assertEquals(await (await handler(post(question))).json(), { status: "unavailable" });
  assertEquals(settles.length, 1);
  assertEquals(settles[0][1], 3);
});

Deno.test("a failed settlement keeps the answer and is logged", async () => {
  const { handler, logs } = setup({ settle: () => Promise.reject(new Error("db")) });
  assertEquals(await (await handler(post(question))).json(), { status: "match", guideId: "club-location-new" });
  assert(logs.some((event) => event.outcome === "settle_failed"));
});

Deno.test("the reservation bounds the real cost of any request", () => {
  const body = buildModelRequest("ș".repeat(300), "locations", clubGuides);
  const bytes = requestBytes(body);
  const reserved = reservationMicroUsd(bytes);
  const worstCase = usageMicroUsd({ inputTokens: bytes + 200, cachedTokens: 0, cacheWriteTokens: bytes + 200, outputTokens: MAX_OUTPUT_TOKENS });
  assert(reserved >= worstCase);
  assertEquals(reservationMicroUsd(1500 - 200), Math.ceil((1500 * 125 + 64 * 500) / 1000));
});

Deno.test("only completed answers in the schema are read", () => {
  const ids = new Set(["a"]);
  const payload = (status: string, text: string) => ({ status, output: [{ type: "message", content: [{ type: "output_text", text }] }] });
  assertEquals(readChoice(payload("completed", '{"status":"match","guideId":"a"}'), ids), { status: "match", guideId: "a" });
  assertEquals(readChoice(payload("incomplete", '{"status":"match","guideId":"a"}'), ids), null);
  assertEquals(readChoice(payload("completed", '{"status":"open","guideId":"a"}'), ids), null);
  assertEquals(readChoice({ status: "completed", output: [{ type: "message", content: [{ type: "refusal", refusal: "no" }] }] }, ids), null);
  for (const text of [
    '{"status":"match","guideId":"a","why":"x"}',
    '{"status":"match"}',
    '{"status":"match","guideId":""}',
    '{"status":"match","guideId":7}',
    '{"status":"clarify","guideId":"a"}',
    '{"status":"none","guideId":null}',
    '["match","a"]',
    '"match"',
  ]) {
    assertEquals(readChoice(payload("completed", text), ids), null, text);
  }
  assertEquals(readChoice(payload("completed", '{"guideId":"","status":"clarify"}'), ids), { status: "clarify" });
  assertEquals(readChoice(payload("completed", '{"status":"match","guideId":"b"}'), ids), { status: "none" });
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

Deno.test("settlement uses the published rates per token kind; the reservation keeps the cache-write margin", () => {
  const usage = (input_tokens: number, output_tokens: number, details?: Record<string, number>) =>
    readUsage({ usage: { input_tokens, output_tokens, ...(details ? { input_tokens_details: details } : {}) } });
  assertEquals(usageMicroUsd(usage(1500, 200, { cached_tokens: 0, cache_write_tokens: 0 })!), 250);
  assertEquals(usageMicroUsd(usage(1800, 12, { cached_tokens: 1700, cache_write_tokens: 0 })!), 33);
  assertEquals(usageMicroUsd(usage(1800, 12, { cached_tokens: 0, cache_write_tokens: 1792 })!), 231);
  assertEquals(usageMicroUsd(usage(1500, 200, { cached_tokens: 0 })!), 288);
  assertEquals(usageMicroUsd(usage(1500, 200)!), 288);
  assertEquals(usage(100, 1, { cached_tokens: 80, cache_write_tokens: 30 }), null);
  assertEquals(usage(100, 1, { cached_tokens: -1 }), null);
  assertEquals(reservationMicroUsd(1300), Math.ceil((1500 * 125 + 64 * 500) / 1000));
  for (const role of ["COACH", "CLUB"] as const) {
    const bytes = requestBytes(buildModelRequest("ș".repeat(300), "locations", guidesForRole(role)));
    const reserved = reservationMicroUsd(bytes);
    const tokens = bytes + 200;
    const allWrites = usageMicroUsd({ inputTokens: tokens, cachedTokens: 0, cacheWriteTokens: tokens, outputTokens: MAX_OUTPUT_TOKENS });
    const standard = usageMicroUsd({ inputTokens: tokens, cachedTokens: 0, cacheWriteTokens: 0, outputTokens: MAX_OUTPUT_TOKENS });
    assert(reserved >= allWrites && allWrites > standard, `${role}: ${bytes} B, reserved ${reserved}, all writes ${allWrites}, standard ${standard}`);
  }
});

Deno.test("a failed provider call is never retried", async () => {
  for (const reply of [() => new Response("{}", { status: 500 }), () => new Response("{}", { status: 429 }), () => Promise.reject(new TypeError("network"))]) {
    const { handler, calls } = setup({ reply });
    await handler(post(question));
    assertEquals(calls.length, 1);
  }
});

Deno.test("an answer outside the schema is unavailable, not a guess", async () => {
  const { handler, settles } = setup({ reply: () => modelAnswer(JSON.stringify({ status: "clarify", guideId: "club-location-new" })) });
  assertEquals(await (await handler(post(question))).json(), { status: "unavailable" });
  assertEquals(settles.length, 1);
});

Deno.test("a real cost above the reservation is recorded and logged", async () => {
  const { handler, settles, reserves, logs } = setup({ reply: () => modelAnswer(JSON.stringify({ status: "none", guideId: "" }), { input_tokens: 1_000_000, output_tokens: 12 }) });
  assertEquals(await (await handler(post(question))).json(), { status: "none" });
  assertEquals(settles, [["call-1", 125_006]]);
  assert(logs.some((event) => event.event === "moti_usage_over_reservation" && event.actualMicroUsd === 125_006 && event.reservedMicroUsd === reserves[0]));
});

for (const role of ["COACH", "CLUB"] as const) {
  Deno.test(`${role}: ordinary price changes reach the provider`, async () => {
    const guideId = `${role.toLowerCase()}.course-edit`;
    const choice = { status: "match", guideId };
    for (const text of [
      "Trebuie să reduc tariful săptămânal. Unde fac asta?",
      "Trebuie sa reduc tariful saptamanal. Unde fac asta?",
      "TREBUIE SA REDUC TARIFUL SAPTAMANAL. UNDE FAC ASTA?",
      "Tariful săptămânal e prea mare. Cum îl reduc?",
      "Reduc prețul pe săptămână. Unde îl modific?",
      "Micșorez tarifele lunare. Cum fac?",
      "Scad pretul pentru curs. Unde intru?",
      "Măresc tariful pentru o ședință. Cum fac?",
    ]) {
      const { handler, calls, reserves } = setup({
        role, guidesForRole, looksSensitive: isSensitiveQuestion,
        reply: () => modelAnswer(JSON.stringify(choice)),
      });
      const response = await handler(post({ question: text, screen: "courses" }));
      assertEquals(await response.json(), choice, text);
      assertEquals(calls.length, 1);
      assertEquals(reserves.length, 1);
    }
  });

  Deno.test(`${role}: private details in price questions stop before reservation`, async () => {
    const { handler, calls, reserves } = setup({ role, guidesForRole, looksSensitive: isSensitiveQuestion });
    for (const text of [
      "Trebuie să reduc tariful săptămânal pentru Andrei Popescu. Unde fac asta?",
      "Trebuie sa reduc tariful saptamanal pentru andrei popescu.",
      "Ana vrea o reducere. Cum schimb tariful?",
      "Reduc prețul pentru fiica mea ioana?",
      "Tariful lui mihai se schimbă?",
      "Cum scad prețul pentru MARIA?",
      "Trebuie să reduc tariful. ANDREI POPESCU a cerut asta.",
      "Trebuie sa reduc tariful pentru copilul andrei.",
      "Trebuie să reduc tariful. Unde îl înscriu pe Andrei Popescu?",
      "Trebuie să reduc tariful. Scriu la test@example.org?",
      "Trebuie sa reduc tariful. Telefon 0722 123 456",
    ]) {
      const response = await handler(post({ question: text, screen: "courses" }));
      assertEquals(response.status, 200);
      assertEquals(await response.json(), { status: "sensitive" }, text);
    }
    assertEquals(reserves, []);
    assertEquals(calls, []);
  });
}

Deno.test("names of people stay on the server, catalog wording passes", () => {
  for (const text of [
    "Unde văd prezența copilului meu Andrei?",
    "copilul meu andrei nu apare la prezenta",
    "fiica mea ioana nu e inscrisa",
    "Cum adaug pe Maria Popescu la curs?",
    "Mama lui Andrei vrea factura",
    "Cum îl înscriu pe Andrei Popescu la curs?",
    "Andrei vine la curs. Cum îl înscriu?",
    "cum îl înscriu pe andrei popescu la curs?",
    "am platit pentru ioana si nu apare",
    "Ana a lipsit azi, cum marchez?",
    "CNP 5010101123456",
    "Sună-mă la 0722 123 456",
    "Ce scriu pentru tariful Mariei?",
    "Ce tarif pun pentru andreea?",
    "Ce monedă aleg pentru andreea?",
  ]) {
    assert(isSensitiveQuestion(text), text);
  }
  for (const text of [
    "Unde pun piscina nouă?",
    "Cum leg contul Stripe?",
    "Cum marchez prezența fiului meu?",
    "Elevul meu nu apare in lista",
    "Unde fac un curs nou? Vreau și o tabără.",
    "cum adaug o locatie noua",
    "Cum confirm plata pentru cursul de inot?",
    "Cum fac factura pe firma?",
    "Buna, cum adaug un curs?",
    "Se poate plati cu cardul?",
    "Ce scriu pentru tariful cursului?",
    "Cum pun reducere pe tariful cursului?",
    "Ce fac pentru tarif?",
    "Unde scriu pentru tarife?",
    "Ce scriu pentru moneda cursului?",
    "Ce aleg pentru monedă?",
  ]) {
    assert(!isSensitiveQuestion(text), text);
  }
  for (const guide of MOTI_GUIDES) {
    for (const phrase of [guide.title, ...guide.phrases]) assert(!isSensitiveQuestion(phrase), `${guide.id}: ${phrase}`);
  }
});

Deno.test("when settling a cost above the reservation fails, the month is stopped and this instance stops calling", async () => {
  const { handler, stops, calls, reserves } = setup({
    settle: () => Promise.reject(new Error("check violation")),
    reply: () => modelAnswer(JSON.stringify({ status: "none", guideId: "" }), { input_tokens: 10_000_000, output_tokens: 1 }),
  });
  assertEquals(await (await handler(post(question))).json(), { status: "none" });
  assertEquals(stops, ["2026-12-01"]);
  assertEquals(await (await handler(post(question))).json(), { status: "unavailable" });
  assertEquals(calls.length, 1);
  assertEquals(reserves.length, 1);
});

Deno.test("an absurd usage is clamped before settlement and never skips it", async () => {
  const { handler, settles, stops } = setup({
    reply: () => modelAnswer(JSON.stringify({ status: "none", guideId: "" }), { input_tokens: 9_000_000_000_000_000, output_tokens: 1 }),
  });
  await handler(post(question));
  assertEquals(settles[0][1], 1_000_000_000_000);
  assertEquals(stops, []);
});

Deno.test("a failed settlement within the reservation does not stop the month", async () => {
  const { handler, stops, calls } = setup({ settle: () => Promise.reject(new Error("db")) });
  await handler(post(question));
  await handler(post(question));
  assertEquals(stops, []);
  assertEquals(calls.length, 2);
});

Deno.test("an answer without usage keeps the reservation through the pending call", async () => {
  const { handler, settles, keeps } = setup({
    reply: () => new Response(JSON.stringify({ status: "completed", output: [{ type: "message", content: [{ type: "output_text", text: '{"status":"none","guideId":""}' }] }] }), { status: 200 }),
  });
  assertEquals(await (await handler(post(question))).json(), { status: "none" });
  assertEquals(settles, []);
  assertEquals(keeps, ["call-1"]);
});

Deno.test("a failed keep is logged and the answer still goes back", async () => {
  const { handler, logs } = setup({ keep: () => Promise.reject(new Error("db")), reply: () => new Response("{}", { status: 500 }) });
  assertEquals(await (await handler(post(question))).json(), { status: "unavailable" });
  assert(logs.some((event) => event.outcome === "keep_failed"));
});

Deno.test("a CLUB keeps the club guides by default and with as club", async () => {
  for (const body of [question, { ...question, as: "club" }]) {
    const { handler, calls, logs } = setup();
    const response = await handler(post(body));
    assertEquals(response.status, 200);
    assert(JSON.stringify(calls[0].body.input).includes("club-location-new"));
    assertEquals(logs, [{ event: "moti_guide", outcome: "match", role: "CLUB" }]);
  }
});

Deno.test("a COACH owner acting as club gets the club guide catalog", async () => {
  const owners: string[] = [];
  const { handler, calls, logs } = setup({
    role: "COACH",
    ownsClub: (userId) => {
      owners.push(userId);
      return Promise.resolve(true);
    },
  });
  const response = await handler(post({ ...question, as: "club" }));
  assertEquals(response.status, 200);
  assertEquals(owners, ["user-1"]);
  assert(JSON.stringify(calls[0].body.input).includes("club-location-new"));
  assertEquals(logs, [{ event: "moti_guide", outcome: "match", role: "CLUB" }]);
});

Deno.test("a COACH keeps the coach catalog by default, even when he owns a club", async () => {
  for (const body of [question, { ...question, as: "coach" }]) {
    const owners: string[] = [];
    const { handler, calls } = setup({
      role: "COACH",
      ownsClub: () => {
        owners.push("asked");
        return Promise.resolve(true);
      },
      reply: () => modelAnswer(JSON.stringify({ status: "match", guideId: "coach-course-new" })),
    });
    const response = await handler(post(body));
    assertEquals(await response.json(), { status: "match", guideId: "coach-course-new" });
    assertEquals(owners, []);
    assert(!JSON.stringify(calls[0].body.input).includes("club-location-new"));
  }
});

Deno.test("a COACH who owns no club cannot ask as club", async () => {
  const { handler, calls, reserves } = setup({ role: "COACH" });
  const response = await handler(post({ ...question, as: "club" }));
  assertEquals(response.status, 403);
  assertEquals((await response.json()).error, "club_not_owned");
  assertEquals(calls.length + reserves.length, 0);
});

Deno.test("a CLUB cannot ask as coach and an invalid subject is refused", async () => {
  const club = setup();
  const response = await club.handler(post({ ...question, as: "coach" }));
  assertEquals(response.status, 403);
  assertEquals((await response.json()).error, "forbidden");
  assertEquals(club.calls.length + club.reserves.length, 0);
  for (const as of ["CLUB", "", null, 1]) {
    const state = setup({ role: "COACH", ownsClub: () => Promise.resolve(true) });
    const invalid = await state.handler(post({ ...question, as }));
    assertEquals(invalid.status, 400);
    assertEquals(state.calls.length + state.reserves.length, 0);
  }
});

Deno.test("camp directions name Participanți and keep both search phrases in both portals", () => {
  for (const role of ["COACH", "CLUB"] as const) {
    const guides = guidesForRole(role);
    for (const key of ["camp-participants", "enrollments-where"]) {
      const guide = guides.find((g) => g.id === role.toLowerCase() + "." + key);
      assert(guide);
      assert(guide.title.includes("înscriși"));
      assert(guide.answer.includes("„Participanți”"));
      assert(guide.steps.some((step) => step.includes("„Participanți”")));
      assert(![guide.answer, ...guide.steps].join(" ").includes("„Înscriși”"));
      if (key === "camp-participants") {
        assert(guide.phrases.includes("inscrisi tabara"));
        assert(guide.phrases.includes("participanti tabara"));
      }
    }
  }
});

Deno.test("disconnecting an assistant has its own web guide and confirmation", () => {
  for (const role of ["COACH", "CLUB"] as const) {
    const portal = role.toLowerCase();
    const guide = guidesForRole(role).find((g) => g.id === portal + ".assistant-disconnect");
    assert(guide);
    assertEquals(guide.platforms, ["web"]);
    assertEquals(guide.destination.path, "/" + portal + "/profile");
    assert(guide.steps[0].includes("Asistenți conectați"));
    assert(guide.steps[1].includes("Deconectează") && guide.steps[2].includes("Deconectează"));
  }
});

Deno.test("assistant notification access uses the active profile and both confirmation labels", () => {
  for (const role of ["COACH", "CLUB"] as const) {
    const portal = role.toLowerCase();
    const access = guidesForRole(role).find((g) => g.id === portal + ".assistant-inbox-access");
    assert(access);
    assertEquals(access.platforms, ["web"]);
    assertEquals(access.destination.path, "/" + portal + "/profile");
    assert(access.steps[0].includes("Asistenți conectați"));
    assert(access.steps[0].includes(role === "COACH" ? "Profilul meu" : "Profil club"));
    assert(access.steps[1].includes("Acces oprit") && access.steps[1].includes("Permite accesul la notificări"));
    assert(access.steps[2].includes("Acces permis") && access.steps[2].includes("Oprește accesul la notificări"));
  }
});

Deno.test("web notifications keep history separate from optional browser alerts", () => {
  for (const role of ["COACH", "CLUB"] as const) {
    const guides = guidesForRole(role);
    const inbox = guides.find((g) => g.id === role.toLowerCase() + ".notifications");
    const alerts = guides.find((g) => g.id === role.toLowerCase() + ".browser-alerts");
    assert(inbox && alerts);
    assertEquals(inbox.platforms, ["web"]);
    assertEquals(alerts.platforms, ["web"]);
    assert(inbox.answer.includes("30 de zile"));
    assert(inbox.steps.join(" ").includes("Marchează ca citită"));
    assert(inbox.steps.join(" ").includes("Marchează toate ca citite"));
    assert(alerts.answer.includes("Dacă activarea nu e disponibilă"));
    for (const label of ["Configurează alertele", "Activează alertele", "Dezactivează notificările"]) {
      assert(alerts.steps.some((step) => step.includes(label)));
    }
  }
});

function linksReadingToLostAlerts(text: string): boolean {
  return text
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/\bnu (?:mai |se |le |iti )*(?:opr|anul|pierd|pierz|bloch|inceteaz|intrerup)\w*/g, " ")
    .split(/[.!?;]+/)
    .some((sentence) =>
      /\b(marc(?:h|a)\w*|citi(?:t|ta|te|ti|rea|re|m|nd)|citesti|citesc|citeste)\b/.test(sentence) &&
      /\balert\w*/.test(sentence) &&
      /\b(opr\w*|anul\w*|dispar\w*|pierd\w*|pierz\w*|incet\w*|intrerup\w*|suspend\w*|blocheaz\w*|renunt\w*|netrimis\w*|nu (?:mai|vei|va|vor|se|pleaca|ajung\w*|prim\w*|trimit\w*|apar\w*))\b/.test(sentence)
    );
}

Deno.test("the reading and alert check catches the known wordings and allows plain advice", () => {
  for (const text of [
    "Marcarea ca citită poate opri alerta din browser.",
    "Dacă le marchezi ca citite, alertele care nu au plecat încă se opresc.",
    "După marcare nu mai primești alerta pentru ele.",
    "Marcarea ca citită anulează alertele în așteptare.",
    "Dacă asistentul marchează notificări ca citite, alertele încă netrimise pentru ele se pot opri.",
    "Pierzi alerta dacă o marchezi ca citită.",
    "Alertele încetează după ce citești notificarea.",
    "Marcarea ca citită întrerupe alertele.",
    "Pentru cele marcate ca citite nu trimitem alerte.",
    "Riști să rămâi fără alertă, pierzând-o prin marcare.",
    "Citirea unei notificări face ca alerta să dispară.",
  ]) assert(linksReadingToLostAlerts(text), text);
  for (const text of [
    "Alertele pot fi oprite oricând.",
    "Marcarea ca citită nu oprește alertele.",
    "Citirea nu anulează și nu întrerupe alertele.",
    "Apasă „Marchează toate ca citite”.",
    "Vezi istoricul, chiar dacă alertele din browser sunt oprite.",
    "Marchează notificarea ca citită. Alertele le oprești din setări.",
  ]) assert(!linksReadingToLostAlerts(text), text);
});

Deno.test("no notification or assistant guide ties reading to lost browser alerts", () => {
  const keys = ["notifications", "browser-alerts", "assistant-disconnect", "assistant-inbox-access"];
  for (const role of ["COACH", "CLUB"] as const) {
    const guides = guidesForRole(role).filter((g) => keys.includes(g.id.split(".")[1]));
    assertEquals(guides.length, keys.length);
    for (const guide of guides) {
      for (const text of [guide.title, guide.answer, ...guide.steps]) {
        assert(!linksReadingToLostAlerts(text), guide.id + ": " + text);
      }
    }
  }
});

Deno.test("The word list keeps short names private and common words open", () => {
  for (const name of [
    "Banea", "Banu", "Bunea", "Cândea", "Codea", "Costea", "Costi", "Deju",
    "Dina", "Dinu", "Fătu", "Golea", "Josu", "Leia", "Lora", "Maia",
    "Manea", "Manu", "Moța", "Moțu", "Mutu", "Nica", "Nicu", "Nistea",
    "Oprescu", "Oprița", "Puia", "Puiu", "Tina", "Veștea",
  ]) {
    for (const text of [
      `Cum mut pe ${name} în altă grupă?`,
      `Cum adaug pe ${name} la curs?`,
      `cum adaug pe ${name.toLowerCase()} la curs`,
    ]) {
      assert(isSensitiveQuestion(text), text);
    }
  }
  for (const text of [
    "Unde văd banul încasat?",
    "Unde văd ce bani am primit?",
    "Cum fac să țină cursul două luni?",
    "Cum se mută o ședință?",
    "Mută cursul în altă zi",
  ]) {
    assert(!isSensitiveQuestion(text), text);
  }
});

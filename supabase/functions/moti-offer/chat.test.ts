import { deepStrictEqual as eq, ok } from "node:assert/strict";
import type { Reservation } from "../moti-guide/handler.ts";
import { createOfferHandler, type OfferDeps } from "./handler.ts";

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
  const sent: Row[] = [], logs: Row[] = [];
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
    log: (event) => void logs.push(event),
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
  return { chat, sent, logs, money };
}

Deno.test("chat mode extracts full course, activity, and camp fields for coach and club", async () => {
  const courseMsg =
    "Creează un curs de înot „Delfinii”, la Sala Mare, joi 17:00-18:00, 12 locuri, 50 lei, descriere: Lecții în apă";
  const activityMsg =
    "Vreau o activitate de o zi „Delfinii”, înot, la Sala Mare, 10.08.2030, 17:00–18:00, 12 locuri, 50 lei, descriere: Lecții în apă";
  const campMsg =
    "Creează o tabără „Delfinii”, la Sala Mare, 10.08.2030 - 15.08.2030, 7-14 ani, 20 locuri, 500 lei";

  const coachSrv = setup();
  eq((await coachSrv.chat(courseMsg)).body, {
    status: "proposal",
    draft: {
      kind: "course",
      name: "Delfinii",
      sport: "înot",
      location: "Sala Mare",
      weekday: 4,
      startTime: "17:00",
      endTime: "18:00",
      capacity: 12,
      price: 50,
      description: "Lecții în apă",
    },
    note:
      "Am actualizat: tipul ofertei, titlul, locația, sportul, descrierea, locurile, prețul, ziua, ora de început și ora de sfârșit.",
  });
  eq((await coachSrv.chat(activityMsg)).body.draft, {
    kind: "activity",
    name: "Delfinii",
    sport: "înot",
    location: "Sala Mare",
    startDate: "2030-08-10",
    startTime: "17:00",
    endTime: "18:00",
    capacity: 12,
    price: 50,
    description: "Lecții în apă",
  });
  eq((await coachSrv.chat(campMsg)).body.draft, {
    kind: "camp",
    name: "Delfinii",
    location: "Sala Mare",
    startDate: "2030-08-10",
    endDate: "2030-08-15",
    ageFrom: 7,
    ageTo: 14,
    capacity: 20,
    price: 500,
  });
  eq([coachSrv.sent, coachSrv.money], [[], []]);

  const clubSrv = setup(undefined, { ownsClub: () => Promise.resolve(true) });
  eq(
    (await clubSrv.chat("Antrenor: Alex Test", {
      as: "club",
      draft: { kind: "course", name: "Delfinii" },
    })).body.draft,
    { kind: "course", name: "Delfinii", coach: "Alex Test" },
  );
  eq(clubSrv.sent, []);
  eq(
    (await coachSrv.chat("Antrenor: Alex Test", { draft: { kind: "course" } }))
      .body.status,
    "clarify",
  );
});

Deno.test("chat mode isolates multiline prose and independent camp rates", async () => {
  const s = setup();
  const rules = "Intrarea e gratis; amenda este 50 lei.\nSunt 15 locuri.";
  const campDraft = {
    kind: "camp",
    name: "Delfinii",
    location: "Sala Mare",
    startDate: "2030-08-10",
    endDate: "2030-08-15",
    capacity: 20,
    price: 500,
  };
  const r1 = await s.chat("Regulamentul este " + rules, { draft: campDraft });
  eq(r1.body.draft, { ...campDraft, rules });
  const r2 = await s.chat("Adulți gratis", { draft: r1.body.draft });
  eq(r2.body.draft, { ...campDraft, rules, adultPrice: 0 });
  const r3 = await s.chat("Copii 300 lei", { draft: r2.body.draft });
  eq(r3.body.draft, { ...campDraft, rules, price: 300, adultPrice: 0 });
  const r4 = await s.chat("Preț adulți: 350", { draft: r3.body.draft });
  eq(r4.body.draft, { ...campDraft, rules, price: 300, adultPrice: 350 });

  const desc = "Înot; echipament 200 lei\nTransport gratis, 2 locuri.";
  const courseDraft = {
    kind: "course",
    name: "Delfinii",
    location: "Sala Mare",
    capacity: 12,
    price: 50,
  };
  eq((await s.chat("Descriere: " + desc, { draft: courseDraft })).body.draft, {
    ...courseDraft,
    description: desc,
  });
  eq([s.sent, s.money], [[], []]);
});

Deno.test("chat mode rejects privacy leaks including Livia regressions without calling OpenAI", async () => {
  const cases = [
    "descriere: Andrei are autism",
    "curs numit Delfinii Maria Popescu are HIV",
    "Curs pentru copilul meu Andrei, 7 ani",
    "Andrei 7 ani, curs de înot",
    "Curs 0722123456",
    "Descriere: contact ana@exemplu.ro",
    "Tabără, card 4111 1111 1111 1111",
    "Curs luni 5010101123456",
    "Regulament: sună pe 0722 123 456",
    "Antrenor: Alex Test 0722123456",
    "Curs cu maria",
  ];
  for (const msg of cases) {
    const s = setup();
    const { body } = await s.chat(msg, { draft: { kind: "course" } });
    eq(body.status, "stopped", msg);
    eq([s.sent, s.money], [[], []], msg);
    ok(!JSON.stringify(s.logs).includes("autism"), msg);
    ok(!JSON.stringify(s.logs).includes("HIV"), msg);
    ok(!JSON.stringify(s.logs).includes("0722"), msg);
  }
});

Deno.test("coach name and draft prose never leak to OpenAI even when model runs", async () => {
  const s = setup(() => reply(modelChat({ name: "[T1]", intent: "update" })), {
    ownsClub: () => Promise.resolve(true),
  });
  const res = await s.chat(
    "Curs de înot, Zbrancovia, Antrenor: Ilarion Popescu",
    {
      as: "club",
      draft: {
        kind: "course",
        location: "Bazinul Secret",
        description: "Descriere privată cu text lung",
        coach: "Alt Antrenor",
      },
    },
  );
  eq(s.sent.length, 1);
  const rawSent = JSON.stringify(s.sent[0]);
  for (
    const secret of [
      "Ilarion",
      "Popescu",
      "Bazinul Secret",
      "Descriere privată",
      "Alt Antrenor",
    ]
  ) ok(!rawSent.includes(secret), "leaked: " + secret);
  eq(res.body.draft, {
    kind: "course",
    name: "Zbrancovia",
    sport: "înot",
    coach: "Ilarion Popescu",
    location: "Bazinul Secret",
    description: "Descriere privată cu text lung",
  });
});

Deno.test("chat mode blocks ambiguous numbers, unsupported payments, and invalid ranges", async () => {
  const baseCourse = {
    kind: "course",
    name: "Delfinii",
    location: "Sala Mare",
    sport: "înot",
    weekday: 4,
    startTime: "17:00",
    endTime: "18:00",
    capacity: 12,
    price: 50,
    description: "Lecții",
  };
  const ambiguous = [
    "1 200 lei",
    "Preț: 29, 90 lei",
    "29 .90 RON",
    "Preț 29 , 90",
    "29,\u202f90 lei",
    "Preț:1 200 lei",
    "preț 1\u202f200 lei",
    "12,5 locuri",
    "locuri: 12.5",
    "12,5 de locuri",
    "1 200 locuri",
    "500 lei copii, adulți gratis",
    "-20 lei",
    "-3 locuri",
    "0 locuri",
    "10-15 locuri",
    "50 sau 80 lei",
    "1.200 lei",
    "500,123 lei",
    "21:00–12:00",
    "31.02.2030",
    "7-14 ani",
    "Regulament: Fără alergat",
    "Adulți gratis",
    "10.08.2030",
  ];
  for (const value of ambiguous) {
    const s = setup();
    const { body } = await s.chat(value, {
      phase: "ready_draft",
      draft: baseCourse,
    });
    eq(body.status, "clarify", value);
    eq(body.draft, baseCourse, value);
    eq([s.sent, s.money], [[], []], value);
  }
  for (const value of ["30 euro", "avans 50 lei", "pachete", "cash", "numerar"]) {
    const s = setup();
    const { body } = await s.chat(value, {
      phase: "ready_draft",
      draft: baseCourse,
    });
    eq(body.status, "form", value);
    eq([s.sent, s.money], [[], []], value);
  }
  eq(
    (await setup().chat("14-7 ani", { draft: { kind: "camp" } })).body.status,
    "clarify",
  );
  eq(
    (await setup().chat("7-14 ani", { draft: { kind: "camp" } })).body.draft,
    { kind: "camp", ageFrom: 7, ageTo: 14 },
  );
});

Deno.test("chat mode enforces strict natural-language confirmation per phase and photo state", async () => {
  const courseDraft = { kind: "course", name: "Delfinii" };
  const campDraft = { kind: "camp", name: "Tabăra" };
  for (const msg of ["creează", "creează-l", "da, creează-l", "hai, fă-l", "salvează"]) {
    const s = setup();
    eq(
      (await s.chat(msg, { phase: "ready_draft", draft: courseDraft })).body,
      { status: "confirm", action: "create" },
      msg,
    );
    eq(s.sent, [], msg);
  }
  for (
    const msg of ["publică", "creează și publică", "ok", "da", "bine", "sigur", "nu crea", "creează?"]
  ) {
    const s = setup();
    eq(
      (await s.chat(msg, { phase: "ready_draft", draft: courseDraft })).body.status,
      "clarify",
      msg,
    );
    eq(s.sent, [], msg);
  }
  const edit = await setup().chat("da, dar schimbă prețul la 80 lei", {
    phase: "ready_draft",
    draft: courseDraft,
  });
  eq(edit.body.status, "proposal");
  eq((edit.body.draft as Row).price, 80);

  for (const msg of ["Creează și publică", "Publică tabăra", "Da, publică", "Public-o"]) {
    eq(
      (await setup().chat(msg, { phase: "ready_camp", draft: campDraft, hasPhoto: true })).body,
      { status: "confirm", action: "publish" },
      msg,
    );
    eq(
      (await setup().chat(msg, { phase: "ready_camp", draft: campDraft, hasPhoto: false })).body.status,
      "clarify",
      msg + " without photo",
    );
  }
  for (
    const msg of ["ok", "da", "bine", "creează", "creează-o", "salvează", "hai, fă-o", "Creează și publică?", "nu publica"]
  ) {
    const s = setup();
    eq(
      (await s.chat(msg, { phase: "ready_camp", draft: campDraft, hasPhoto: true })).body.status,
      "clarify",
      msg,
    );
    eq(s.sent, [], msg);
  }
  for (const msg of ["Creează", "Creează și publică"]) {
    eq(
      (await setup().chat(msg, { phase: "collecting", draft: courseDraft })).body.status,
      "clarify",
    );
  }
});

Deno.test("chat mode handles cancel and help distinctly without losing draft on help", async () => {
  for (const msg of ["anulează", "renunț", "nu mai vreau", "lasă așa", "las-o baltă"]) {
    eq((await setup().chat(msg, { draft: { kind: "course" } })).body, {
      status: "cancelled",
    });
  }
  const keepGoing = await setup().chat("nu anula, schimbă prețul la 80 lei", {
    draft: { kind: "course" },
  });
  eq(keepGoing.body.status, "proposal");
  eq((keepGoing.body.draft as Row).price, 80);

  const helpSrv = setup();
  eq(
    (await helpSrv.chat("Cum funcționează plățile?", {
      phase: "ready_draft",
      draft: { kind: "course", name: "Delfinii" },
    })).body,
    { status: "help", draft: { kind: "course", name: "Delfinii" } },
  );
  eq(helpSrv.sent, []);
});

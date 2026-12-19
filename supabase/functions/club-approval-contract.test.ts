import { withCors } from "./_shared/cors.ts";
import { TERMS_VERSION } from "./_shared/terms-version.ts";
import type { EnrollmentServices } from "./_shared/enrollment-pricing.ts";
import { createValidationHandler } from "./validate-enrollment/handler.ts";
import { createEnrollmentHandler } from "./create-enrollment/handler.ts";
import { validateCompetitionRegistrationHandler } from "./validate-competition-registration/handler.ts";
import { createCompetitionRegistrationHandler } from "./create-competition-registration/handler.ts";
import { createPaymentIntentHandler, type PaymentIntentServices } from "./create-payment-intent/handler.ts";
import { createCheckoutSessionHandler, type CheckoutSessionServices } from "./create-checkout-session/handler.ts";

type Row = Record<string, unknown>;
type Result = { data: unknown; error: { message: string } | null };

const GATE = { error: "Clubul organizator nu este aprobat momentan. Înscrierile sunt oprite.", code: "CLUB_NOT_APPROVED" };
const OFFERS: Record<string, string> = { APPROVED: "club-approved", PENDING: "club-pending", SOLO: "" };
const STRIPE_READY = { stripe_account_id: "acct_ready", stripe_onboarding_complete: true, stripe_charges_enabled: true, stripe_payouts_enabled: true };
const TABLES: Record<string, string> = { COURSE: "courses", CAMP: "camps", ACTIVITY: "activities", COMPETITION: "competitions" };

function equal(actual: unknown, expected: unknown, label: string) {
  if (JSON.stringify(actual) !== JSON.stringify(expected)) {
    throw new Error(`${label}: expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`);
  }
}

class Query implements PromiseLike<Result> {
  private filters: [string, unknown[]][] = [];
  private one = false;
  private changes: Row | null = null;
  constructor(private db: FakeDb, private table: string) {}
  select() { return this; }
  eq(column: string, value: unknown) { this.filters.push([column, [value]]); return this; }
  is(column: string, value: unknown) { return this.eq(column, value); }
  in(column: string, values: unknown[]) { this.filters.push([column, values]); return this; }
  single() { this.one = true; return this; }
  maybeSingle() { this.one = true; return this; }
  update(values: Row) { this.changes = values; return this; }
  then<A = Result, B = never>(
    ok?: ((value: Result) => A | PromiseLike<A>) | null,
    fail?: ((reason: unknown) => B | PromiseLike<B>) | null,
  ): PromiseLike<A | B> {
    const rows = (this.db.tables[this.table] ?? []).filter((row) =>
      this.filters.every(([column, values]) => values.includes(row[column] ?? null))
    );
    if (this.changes) {
      for (const row of rows) Object.assign(row, this.changes);
      this.db.writes.push({ table: this.table, values: this.changes });
    }
    const shaped = rows.map((row) => this.table === "enrollments"
      ? { ...row, child: this.db.tables.children.find((child) => child.id === row.child_id) ?? null }
      : row);
    const data = structuredClone(this.one ? shaped[0] ?? null : shaped);
    const error = this.one && !shaped.length ? { message: "Expected one row" } : null;
    return Promise.resolve({ data, error }).then(ok, fail);
  }
}

class FakeDb {
  access = true;
  rpcCalls: { name: string; args: Row }[] = [];
  writes: { table: string; values: Row }[] = [];
  batchError: { code: string; message: string; details: string } | null = null;
  tables: Record<string, Row[]> = {
    clubs: [{ id: "club-approved", approved_at: "2026-12-01T00:00:00Z", ...STRIPE_READY }, { id: "club-pending", approved_at: null, ...STRIPE_READY }],
    coach_profiles: [{ user_id: "coach", ...STRIPE_READY }],
    children: [{ id: "child-a", name: "Copil A", parent_id: "parent", birth_date: "2016-01-01" }],
    profiles: [{ id: "parent", name: "Ana Părinte" }],
    courses: [], camps: [], activities: [], competitions: [], course_packages: [], enrollments: [], payments: [],
  };

  constructor() {
    for (const [state, clubId] of Object.entries(OFFERS)) {
      const id = state.toLowerCase();
      const club_id = clubId || null;
      this.tables.courses.push({ id, club_id, coach_id: "coach", active: true, price_per_session: 1500, currency: "RON", capacity: null });
      this.tables.camps.push({ id, club_id, coach_id: club_id ? null : "coach", currency: "RON", capacity: null, allow_cash: true, price: 9000, pricing_mode: "single" });
      this.tables.activities.push({ id, club_id, coach_id: "coach", active: true, price: 2500, currency: "RON", capacity: null });
      this.tables.competitions.push({ id, club_id, start_at: "2099-06-01T08:00:00Z",
        registration_deadline_at: "2099-05-01T08:00:00Z", allow_cash: true });
    }
  }

  from(table: string) { return new Query(this, table); }
  channel() { return { send: () => Promise.resolve() }; }
  removeChannel() { return Promise.resolve("ok"); }

  clubApproved(kind: string, entityId: string) {
    const offer = this.tables[TABLES[kind]].find((row) => row.id === entityId);
    if (!offer || !offer.club_id) return true;
    return this.tables.clubs.some((club) => club.id === offer.club_id && club.approved_at !== null);
  }

  rpc(name: string, args: Row) {
    this.rpcCalls.push({ name, args: structuredClone(args) });
    if (name === "enrollment_offer_club_approved") {
      return Promise.resolve({ data: this.clubApproved(String(args.p_kind), String(args.p_entity_id)), error: null });
    }
    if (name === "enrollment_offer_has_access") return Promise.resolve({ data: this.access, error: null });
    if (name === "freeze_payment_intent_request") return Promise.resolve({ data: args.p_params, error: null });
    if (name === "save_enrollment_batch_with_acceptance") {
      if (this.batchError) return Promise.resolve({ data: null, error: this.batchError });
      return Promise.resolve({ data: { enrollmentId: "enr-new", enrollmentIds: ["enr-new"], createdEnrollmentIds: ["enr-new"],
        prices: [{ childId: "child-a", amount: 2500, currency: "RON" }], requiresPaymentIntent: true }, error: null });
    }
    return Promise.resolve({ data: null, error: { message: `Unexpected RPC ${name}` } });
  }

  addEnrollment(kind: string, entityId: string, gatewayId: string | null = null) {
    this.tables.enrollments.push({ id: "enr-old", kind, entity_id: entityId, child_id: "child-a", adult_profile_id: null, status: "PENDING" });
    this.tables.payments.push({ id: "pay-old", enrollment_id: "enr-old", method: "CARD", status: "PENDING", amount: 2500,
      currency: "RON", gateway_txn_id: gatewayId, pricing_snapshot: null, billing_email: null, billing_name: "Ana Părinte" });
  }
}

function setup() {
  const db = new FakeDb();
  const stripeCalls: string[] = [];
  const stripe = {
    paymentIntents: {
      create: (params: Row) => {
        stripeCalls.push("intent");
        return Promise.resolve({ id: "pi_new", client_secret: "pi_new_secret", amount: params.amount, currency: "ron",
          metadata: params.metadata, status: "requires_payment_method", payment_method_types: ["card"], livemode: false,
          payment_method: null });
      },
    },
    checkout: {
      sessions: {
        create: (params: { metadata: Row; line_items: { price_data: { unit_amount: number } }[] }) => {
          stripeCalls.push("session");
          return Promise.resolve({ id: "cs_new", url: "https://stripe.test/cs_new", metadata: params.metadata, currency: "ron",
            amount_total: params.line_items.reduce((sum, line) => sum + line.price_data.unit_amount, 0) });
        },
      },
    },
  };
  const getUser = () => Promise.resolve({ id: "parent" });
  const services: EnrollmentServices = {
    db: db as unknown as EnrollmentServices["db"], getUser, getUserRole: () => Promise.resolve("PARENT"),
  };
  const post = (handler: (req: Request) => Promise<Response>, body: Row) =>
    withCors(handler)(new Request("https://edge.test", { method: "POST", body: JSON.stringify(body) }));
  return {
    db,
    stripeCalls,
    validate: (body: Row) => post(createValidationHandler(services), body),
    create: (body: Row) => post(createEnrollmentHandler(services), { acceptance: { termsVersion: TERMS_VERSION }, ...body }),
    validateCompetition: (body: Row) => post(validateCompetitionRegistrationHandler(services), body),
    createCompetition: (body: Row) => post(createCompetitionRegistrationHandler(services), body),
    intent: (body: Row) => post(createPaymentIntentHandler({ db: services.db, getUser,
      getStripe: () => stripe as unknown as ReturnType<PaymentIntentServices["getStripe"]> }), body),
    session: (body: Row) => post(createCheckoutSessionHandler({ db: services.db, getUser,
      getStripe: () => stripe as unknown as ReturnType<CheckoutSessionServices["getStripe"]>,
      frontendUrl: () => "https://motion.test" }), body),
  };
}

Deno.test("an approved club and a coach without a club keep enrolling as today", async () => {
  for (const entityId of ["approved", "solo"]) {
    const { validate, create, db } = setup();
    const quote = await validate({ kind: "ACTIVITY", entityId, childIds: ["child-a"] });
    equal(quote.status, 200, `${entityId} quote status`);
    const result = (await quote.json()).results[0];
    equal(result.eligible, true, `${entityId} child eligible`);
    const created = await create({ kind: "ACTIVITY", entityId, childIds: ["child-a"], paymentMethod: "CARD",
      priceVersions: { "child-a": result.priceVersion } });
    equal(created.status, 200, `${entityId} create status`);
    equal(db.rpcCalls.filter((call) => call.name === "save_enrollment_batch_with_acceptance").length, 1, `${entityId} batch saved`);
    equal(db.rpcCalls.find((call) => call.name === "enrollment_offer_club_approved")?.args,
      { p_kind: "ACTIVITY", p_entity_id: entityId }, `${entityId} gate asked`);
  }
});

Deno.test("an offer of a club that is not approved refuses quotes and new enrollments of every kind", async () => {
  for (const kind of ["COURSE", "CAMP", "ACTIVITY"]) {
    const { validate, create, db } = setup();
    const quote = await validate({ kind, entityId: "pending", childIds: ["child-a"] });
    equal(quote.status, 409, `${kind} quote status`);
    equal(await quote.json(), GATE, `${kind} quote body`);
    for (const paymentMethod of ["CARD", "CASH"]) {
      const created = await create({ kind, entityId: "pending", childIds: ["child-a"], paymentMethod, priceVersions: {} });
      equal(created.status, 409, `${kind} ${paymentMethod} status`);
      equal(await created.json(), GATE, `${kind} ${paymentMethod} body`);
    }
    equal(db.rpcCalls.filter((call) => call.name === "save_enrollment_batch_with_acceptance"), [], `${kind} nothing saved`);
    equal(db.writes, [], `${kind} no writes`);
  }
});

Deno.test("an unpaid enrollment at a club that lost approval cannot start a new card checkout", async () => {
  const { create, db } = setup();
  db.addEnrollment("ACTIVITY", "pending");
  const created = await create({ kind: "ACTIVITY", entityId: "pending", childIds: ["child-a"], paymentMethod: "CARD", priceVersions: {} });
  equal(created.status, 409, "Retry status");
  equal(await created.json(), GATE, "Retry body");
  equal(db.tables.enrollments[0].status, "PENDING", "Existing enrollment untouched");
  equal(db.tables.payments[0].status, "PENDING", "Existing payment untouched");
  equal(db.writes, [], "No writes");
});

Deno.test("the database club gate keeps its code when approval is withdrawn during checkout", async () => {
  const { validate, create, db } = setup();
  const result = (await (await validate({ kind: "ACTIVITY", entityId: "approved", childIds: ["child-a"] })).json()).results[0];
  db.batchError = { code: "23514", message: GATE.error, details: "CLUB_NOT_APPROVED" };
  const created = await create({ kind: "ACTIVITY", entityId: "approved", childIds: ["child-a"], paymentMethod: "CARD",
    priceVersions: { "child-a": result.priceVersion } });
  equal(created.status, 409, "Database refusal status");
  equal(await created.json(), GATE, "Database refusal body");
});

Deno.test("competition registration is gated by club approval before the subscription check", async () => {
  const selections = [{ childId: "child-a", categoryId: "category" }];
  for (const [entityId, gated] of [["pending", true], ["approved", false], ["solo", false]] as const) {
    const { validateCompetition, createCompetition, db } = setup();
    db.access = false;
    const quote = await validateCompetition({ competitionId: entityId, selections });
    const created = await createCompetition({ competitionId: entityId, selections, paymentMethod: "CASH" });
    for (const [label, response] of [["quote", quote], ["create", created]] as const) {
      equal(response.status, 409, `${entityId} ${label} status`);
      equal((await response.json()).code, gated ? "CLUB_NOT_APPROVED" : "SUBSCRIPTION_INACTIVE", `${entityId} ${label} code`);
    }
    equal(db.rpcCalls.filter((call) => call.name === "save_competition_registration_with_acceptance"), [], `${entityId} nothing saved`);
  }
});

Deno.test("a payment intent is created only when the club is approved or the offer has no club", async () => {
  for (const [entityId, gated] of [["pending", true], ["approved", false], ["solo", false]] as const) {
    const { intent, db, stripeCalls } = setup();
    db.addEnrollment("CAMP", entityId);
    const response = await intent({ enrollmentId: "enr-old" });
    if (gated) {
      equal(response.status, 409, `${entityId} status`);
      equal(await response.json(), GATE, `${entityId} body`);
      equal(stripeCalls, [], `${entityId} Stripe not called`);
      equal(db.rpcCalls.some((call) => call.name === "freeze_payment_intent_request"), false, `${entityId} nothing frozen`);
      equal([db.tables.payments[0].status, db.tables.payments[0].gateway_txn_id], ["PENDING", null], `${entityId} payment untouched`);
    } else {
      equal(response.status, 200, `${entityId} status`);
      equal((await response.json()).clientSecret, "pi_new_secret", `${entityId} client secret`);
      equal(stripeCalls, ["intent"], `${entityId} Stripe called once`);
    }
  }
});

Deno.test("a Checkout session is opened only when the club is approved or the offer has no club", async () => {
  for (const [entityId, gated] of [["pending", true], ["approved", false], ["solo", false]] as const) {
    const { session, db, stripeCalls } = setup();
    db.addEnrollment("CAMP", entityId);
    const response = await session({ enrollmentIds: ["enr-old"] });
    if (gated) {
      equal(response.status, 409, `${entityId} status`);
      equal(await response.json(), GATE, `${entityId} body`);
      equal(stripeCalls, [], `${entityId} Stripe not called`);
      equal(db.writes, [], `${entityId} no writes`);
    } else {
      equal(response.status, 200, `${entityId} status`);
      equal((await response.json()).url, "https://stripe.test/cs_new", `${entityId} url`);
      equal(stripeCalls, ["session"], `${entityId} Stripe called once`);
    }
  }
});

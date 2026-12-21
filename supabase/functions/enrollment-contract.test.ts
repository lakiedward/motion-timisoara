import { enrollmentAgeReason } from "./_shared/enrollment-age.ts";
import { bucharestToday } from "./_shared/course-package.ts";
import { buildCheckoutAcceptance, TERMS_SHA256, TERMS_VERSION, rulesFingerprint, sha256Hex } from "./_shared/checkout-acceptance.ts";
import { ACCEPTED_TERMS } from "./_shared/terms-version.ts";
import { createValidationHandler } from "./validate-enrollment/handler.ts";
import { createEnrollmentHandler } from "./create-enrollment/handler.ts";
import { withCors } from "./_shared/cors.ts";
import type { EnrollmentServices } from "./_shared/enrollment-pricing.ts";
import type { PriceSnapshot } from "./_shared/price-snapshot.ts";

type Row = Record<string, unknown>;
type Filter = { column: string; values: unknown[] };
type QueryResult = { data: Row | Row[] | null; error: { message: string } | null; count: number };
type Mutation = { table: string; operation: string; values: Row; filters: Filter[] };
type ChildQuote = { childId: string; eligible: boolean; amount?: number; currency?: string; priceVersion?: string; pricingSnapshot?: PriceSnapshot; name: string; reason?: string };

function equal(actual: unknown, expected: unknown, label = "Values differ") {
  if (JSON.stringify(actual) !== JSON.stringify(expected)) {
    throw new Error(`${label}: expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`);
  }
}

function assert(condition: unknown, label: string): asserts condition {
  if (!condition) throw new Error(label);
}

class FakeQuery implements PromiseLike<QueryResult> {
  private filters: Filter[] = [];
  private operation = "select";
  private values: Row = {};
  private one = false;
  private allowEmpty = false;
  private head = false;

  constructor(private db: FakeDatabase, private table: string) {}

  select(_columns?: string, options?: Row) { this.head = options?.head === true; return this; }
  eq(column: string, value: unknown) { this.filters.push({ column, values: [value] }); return this; }
  is(column: string, value: unknown) { return this.eq(column, value); }
  in(column: string, values: unknown[]) { this.filters.push({ column, values }); return this; }
  single() { this.one = true; return this; }
  maybeSingle() { this.one = true; this.allowEmpty = true; return this; }
  insert(values: Row) { this.operation = "insert"; this.values = values; return this; }
  update(values: Row) { this.operation = "update"; this.values = values; return this; }

  then<TResult1 = QueryResult, TResult2 = never>(
    onfulfilled?: ((value: QueryResult) => TResult1 | PromiseLike<TResult1>) | null,
    onrejected?: ((reason: unknown) => TResult2 | PromiseLike<TResult2>) | null,
  ): PromiseLike<TResult1 | TResult2> {
    return Promise.resolve().then(() => this.execute()).then(onfulfilled, onrejected);
  }

  private execute(): QueryResult {
    if (this.head && this.db.capacityError) return { data: null, error: { message: "Capacity unavailable" }, count: 0 };
    const table = this.db.tables[this.table];
    if (!table) throw new Error(`Unexpected table ${this.table}`);
    if (this.operation !== "select") {
      this.db.attempts.push({ table: this.table, operation: this.operation, values: structuredClone(this.values), filters: structuredClone(this.filters) });
      if (this.operation === "update" && this.table === "payments") this.db.beforePaymentUpdate?.();
    }
    let rows = table.filter((row) => this.filters.every((filter) => filter.values.includes(
      filter.column === "pricing_snapshot->>priceVersion" ? (row.pricing_snapshot as PriceSnapshot)?.priceVersion : row[filter.column],
    )));
    if (this.operation === "insert") {
      const inserted = { id: `${this.table}-${++this.db.sequence}`, ...this.values };
      table.push(inserted);
      rows = [inserted];
      this.db.writes.push({ table: this.table, operation: this.operation, values: structuredClone(inserted), filters: [] });
    } else if (this.operation === "update") {
      for (const row of rows) {
        Object.assign(row, this.values);
        this.db.writes.push({ table: this.table, operation: this.operation, values: structuredClone(this.values), filters: structuredClone(this.filters) });
      }
    }
    if (this.one && rows.length !== 1) {
      if (this.allowEmpty && rows.length === 0) return { data: null, error: null, count: 0 };
      return { data: null, error: { message: "Expected one row" }, count: rows.length };
    }
    return { data: structuredClone(this.one ? rows[0] : rows), error: null, count: rows.length };
  }
}

class FakeDatabase {
  sequence = 0;
  attempts: Mutation[] = [];
  writes: Mutation[] = [];
  rpcCalls: { name: string; childId: string; campId: string }[] = [];
  prices: Record<string, number | null> = { "child-a": 12000, "child-b": 18000 };
  adultPrice: { amount: number; currency: string; eur_ron_rate_micros: number | null } | null = null;
  adultRpcError = false;
  rpcErrorChild: string | null = null;
  capacityError = false;
  beforePaymentUpdate?: () => void;
  batchCalls: Row[] = [];
  files: Record<string, string> = {};
  storageError = false;
  downloads: string[] = [];
  batchError: { code: string; message: string; details?: string } | null = null;
  tables: Record<string, Row[]> = {
    children: [
      { id: "child-a", name: "Copil A", parent_id: "parent", birth_date: "2018-09-01" },
      { id: "child-b", name: "Copil B", parent_id: "parent", birth_date: "2014-09-01" },
    ],
    profiles: [{ id: "parent", name: "Ana Părinte" }],
    camps: [{ id: "camp", price: 99999, pricing_mode: "by_age", currency: "RON", capacity: null, allow_cash: true, coach_id: "coach", club_id: null }],
    courses: [{ id: "course", price_per_session: 1500, currency: "RON", capacity: null, active: true, age_from: null, age_to: null, coach_id: "coach", club_id: null, payment_recipient: "COACH" }],
    course_packages: [],
    activities: [{ id: "activity", price: 2500, currency: "RON", capacity: null, active: true, coach_id: "coach", club_id: null, payment_recipient: "COACH" }],
    coach_profiles: [{ user_id: "coach", stripe_account_id: "acct_coach", stripe_onboarding_complete: true, stripe_charges_enabled: true, stripe_payouts_enabled: true }],
    clubs: [],
    enrollments: [],
    payments: [],
  };

  from(table: string) { return new FakeQuery(this, table); }
  storage = {
    from: (bucket: string) => ({
      download: (path: string) => {
        this.downloads.push(`${bucket}/${path}`);
        const content = this.files[`${bucket}/${path}`];
        return Promise.resolve(this.storageError || content === undefined
          ? { data: null, error: { message: "Object not found" } }
          : { data: new Blob([content]), error: null });
      },
    }),
  };
  channel(_name: string) { return { send: (_message: unknown) => Promise.resolve() }; }

  removeChannel(_channel: unknown) { return Promise.resolve("ok"); }

  offerAccess = true;
  accessChecks: Row[] = [];

  async rpc(name: string, args: Row) {
    if (name === "enrollment_offer_club_approved") return Promise.resolve({ data: true, error: null });
    if (name === "enrollment_offer_has_access") {
      this.accessChecks.push(args);
      return Promise.resolve({ data: this.offerAccess, error: null });
    }
    if (name === "save_enrollment_batch_with_acceptance") return this.saveBatch(args);
    if (name === "enrollment_camp_adult_offer") {
      return Promise.resolve({
        data: this.adultPrice,
        error: this.adultRpcError ? { message: "Adult pricing unavailable" } : null,
      });
    }
    const childId = String(args.p_child_id);
    const campId = String(args.p_camp_id);
    equal(name, "enrollment_camp_offer", "Server pricing RPC");
    this.rpcCalls.push({ name, childId, campId });
    return Promise.resolve({
      data: { amount: this.prices[childId] ?? null, currency: this.tables.camps[0].currency,
        eur_ron_rate_micros: this.tables.camps[0].eur_ron_rate_micros ?? null },
      error: this.rpcErrorChild === childId ? { message: "Pricing unavailable" } : null,
    });
  }

  saveBatch(args: Row) {
    this.batchCalls.push(structuredClone(args));
    if (this.batchError) return { data: null, error: this.batchError };
    this.beforePaymentUpdate?.();
    const before = structuredClone(this.tables);
    const writesBefore = this.writes.length;
    const ids: string[] = [];
    const createdIds: string[] = [];
    const prices: Row[] = [];
    const quotes = args.p_quotes as { childId?: string | null; adultProfileId?: string | null; amount: number; currency: string; priceVersion: string; snapshot: PriceSnapshot | null }[];
    const billing = args.p_billing as Record<string, string> | null;
    for (const quote of quotes) {
      let enrollment = this.tables.enrollments.find((row) => row.kind === args.p_kind && row.entity_id === args.p_entity_id &&
        (quote.adultProfileId ? row.adult_profile_id === quote.adultProfileId : row.child_id === quote.childId) &&
        ["PENDING", "ACTIVE"].includes(String(row.status)));
      let payment = enrollment && this.tables.payments.find((row) => row.enrollment_id === enrollment!.id);
      const compatible = payment && payment.amount === quote.amount && payment.currency === quote.currency &&
        JSON.stringify(payment.pricing_snapshot ?? null) === JSON.stringify(quote.snapshot);
      const paidReplay = enrollment?.status === "ACTIVE" && !!payment && ["SUCCEEDED", "PARTIAL"].includes(String(payment.status)) && compatible &&
        (payment.amount === 0 || (payment.method === "CARD" && payment.gateway_txn_id));
      if (payment && !paidReplay && ((!['PENDING','FAILED','CANCELLED'].includes(String(payment.status))) ||
        ((payment.gateway_txn_id || payment.pricing_snapshot) && !compatible))) {
        this.tables = before;
        this.writes.splice(writesBefore);
        return { data: null, error: { code: "23514", message: "Plata s-a schimbat." } };
      }
      if (!enrollment) {
        enrollment = { id: `enrollments-${++this.sequence}`, child_id: quote.childId ?? null,
          adult_profile_id: quote.adultProfileId ?? null, kind: args.p_kind,
          entity_id: args.p_entity_id, status: quote.amount === 0 ? "ACTIVE" : "PENDING", purchased_sessions: 0, remaining_sessions: 0, sessions_used: 0 };
        this.tables.enrollments.push(enrollment);
        createdIds.push(String(enrollment.id));
        this.writes.push({ table: "enrollments", operation: "insert", values: structuredClone(enrollment), filters: [] });
      }
      if (!paidReplay && (!payment || payment.method !== args.p_method || payment.status !== "PENDING" || billing || (!payment.gateway_txn_id && !payment.pricing_snapshot))) {
        const values: Row = { method: args.p_method, amount: quote.amount, currency: quote.currency, pricing_snapshot: quote.snapshot, status: quote.amount === 0 ? "SUCCEEDED" : "PENDING" };
        if (billing && args.p_method === "CARD") Object.assign(values, { billing_name: billing.name, billing_email: billing.email,
          billing_address_line1: billing.addressLine1, billing_city: billing.city, billing_postal_code: billing.postalCode, billing_country: "RO" });
        const operation = payment ? "update" : "insert";
        if (payment) Object.assign(payment, values);
        else {
          payment = { id: `payments-${++this.sequence}`, enrollment_id: enrollment.id, ...values };
          this.tables.payments.push(payment);
        }
        this.writes.push({ table: "payments", operation, values: structuredClone(values), filters: [] });
      }
      if (quote.amount === 0) enrollment.status = "ACTIVE";
      ids.push(String(enrollment.id));
      prices.push({
        ...(quote.childId ? { childId: quote.childId } : {}),
        ...(quote.adultProfileId ? { adultProfileId: quote.adultProfileId } : {}),
        amount: quote.amount, currency: quote.currency,
      });
    }
    return { data: { enrollmentId: ids[0], enrollmentIds: ids, createdEnrollmentIds: createdIds, prices,
      requiresPaymentIntent: args.p_method === "CARD" && quotes.some((quote) => quote.amount > 0) }, error: null };
  }

}

function fixture(role = "PARENT", kind = "CAMP", sessionPackageSize = 1) {
  const db = new FakeDatabase();
  const services: EnrollmentServices = {
    db: db as unknown as EnrollmentServices["db"],
    getUser: () => Promise.resolve({ id: "parent" }),
    getUserRole: () => Promise.resolve(role),
  };
  const validateHandler = withCors(createValidationHandler(services));
  const enrollHandler = withCors(createEnrollmentHandler(services));
  const request = (body: Row) => new Request("http://localhost/enrollment-contract", {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
  });
  return {
    db,
    validate: (childIds = ["child-a", "child-b"], extra: Row = {}) => validateHandler(request({ kind, entityId: kind.toLowerCase(), childIds, sessionPackageSize, ...extra })),
    create: (childIds = ["child-a", "child-b"], priceVersions: Record<string, string> = {}, extra: Row = {}) =>
      enrollHandler(request({ kind, entityId: kind.toLowerCase(), childIds, sessionPackageSize, paymentMethod: "CARD", priceVersions,
        acceptance: { termsVersion: TERMS_VERSION }, ...extra })),
  };
}

type Fixture = ReturnType<typeof fixture>;

async function quote(context: Fixture, childIds = ["child-a", "child-b"]) {
  const response = await context.validate(childIds);
  equal(response.status, 200);
  const body = await response.json() as { results: ChildQuote[] };
  equal(context.db.attempts.length, 0, "Validation must never mutate data");
  return {
    results: body.results,
    versions: Object.fromEntries(body.results.filter((row) => row.priceVersion).map((row) => [row.childId, row.priceVersion!])),
  };
}

function pending(context: Fixture, status = "PENDING", gateway: string | null = null) {
  context.db.tables.enrollments.push({ id: "draft-a", child_id: "child-a", kind: "CAMP", entity_id: "camp", status: "PENDING" });
  context.db.tables.payments.push({
    id: "payment-a", enrollment_id: "draft-a", status, gateway_txn_id: gateway,
    amount: 7000, currency: "RON", method: "CARD",
    pricing_snapshot: null,
  });
}

Deno.test("validation prices each owned child on the server and returns opaque versions without writes", async () => {
  const context = fixture();
  const result = await quote(context);
  equal(result.results.map((row) => [row.childId, row.amount, row.currency, row.eligible]), [
    ["child-a", 12000, "RON", true], ["child-b", 18000, "RON", true],
  ]);
  assert(result.results.every((row) => /^[a-f0-9]{64}$/.test(row.priceVersion ?? "")), "Each child needs a SHA-256 version");
  equal(context.db.rpcCalls.map((call) => [call.childId, call.campId]), [["child-a", "camp"], ["child-b", "camp"]]);
});

for (const paymentMethod of ["CARD", "CASH"]) {
  Deno.test(`creation persists distinct per-child RPC amounts for ${paymentMethod} and ignores submitted amounts`, async () => {
    const context = fixture();
    const quoted = await quote(context);
    const response = await context.create(undefined, quoted.versions, { paymentMethod, amount: 1, prices: { "child-a": 1 } });
    equal(response.status, 200);
    const body = await response.json();
    equal(body.enrollmentIds.length, 2);
    equal(body.requiresPaymentIntent, paymentMethod === "CARD");
    for (const [childId, expectedAmount] of [["child-a", 12000], ["child-b", 18000]]) {
      const enrollment = context.db.tables.enrollments.find((row) => row.child_id === childId);
      assert(enrollment, "Each child must have its own enrollment");
      const payment = context.db.tables.payments.find((row) => row.enrollment_id === enrollment.id);
      equal([payment?.amount, payment?.currency, payment?.method], [expectedAmount, "RON", paymentMethod]);
    }
    equal(body.prices.map((row: Row) => [row.childId, row.amount]), [["child-a", 12000], ["child-b", 18000]]);
    equal(context.db.rpcCalls.length, 4, "Creation must independently recompute both prices");
  });
}

Deno.test("single-mode camps still use the authoritative RPC result for every child", async () => {
  const context = fixture();
  context.db.tables.camps[0].pricing_mode = "single";
  context.db.prices = { "child-a": 25000, "child-b": 25000 };
  const quoted = await quote(context);
  equal((await context.create(undefined, quoted.versions)).status, 200);
  equal(context.db.tables.payments.map((row) => row.amount), [25000, 25000]);
});

Deno.test("a free age category activates without a payment intent", async () => {
  const context = fixture();
  context.db.prices = { "child-a": 0 };
  const quoted = await quote(context, ["child-a"]);
  equal(quoted.results[0].amount, 0);
  const response = await context.create(["child-a"], quoted.versions);
  equal(response.status, 200);
  const body = await response.json();
  equal(body.requiresPaymentIntent, false);
  equal(body.prices, [{ childId: "child-a", amount: 0, currency: "RON" }]);
  const enrollment = context.db.tables.enrollments.find((row) => row.child_id === "child-a");
  const payment = context.db.tables.payments.find((row) => row.enrollment_id === enrollment?.id);
  equal([enrollment?.status, payment?.amount, payment?.status], ["ACTIVE", 0, "SUCCEEDED"]);
});

Deno.test("a mixed free and paid camp batch charges only the paid child", async () => {
  const context = fixture();
  context.db.prices = { "child-a": 0, "child-b": 18000 };
  const quoted = await quote(context);
  const response = await context.create(undefined, quoted.versions);
  equal(response.status, 200);
  const body = await response.json();
  equal(body.requiresPaymentIntent, true);
  const free = context.db.tables.enrollments.find((row) => row.child_id === "child-a");
  const paid = context.db.tables.enrollments.find((row) => row.child_id === "child-b");
  equal(free?.status, "ACTIVE");
  equal(paid?.status, "PENDING");
  equal(context.db.tables.payments.find((row) => row.enrollment_id === free?.id)?.status, "SUCCEEDED");
  equal(context.db.tables.payments.find((row) => row.enrollment_id === paid?.id)?.status, "PENDING");
});

Deno.test("an organizer without Stripe refuses paid card enrollments before writes but keeps cash and free ones", async () => {
  const context = fixture();
  context.db.tables.coach_profiles[0].stripe_charges_enabled = false;
  const validation = await context.validate();
  equal((await validation.json()).cardAvailable, false);
  const quoted = await quote(context);
  const card = await context.create(undefined, quoted.versions);
  equal([card.status, (await card.json()).code], [409, "CARD_UNAVAILABLE"]);
  equal(context.db.batchCalls, []);
  equal((await context.create(undefined, quoted.versions, { paymentMethod: "CASH" })).status, 200);
  const free = fixture();
  free.db.tables.coach_profiles[0].stripe_charges_enabled = false;
  free.db.prices = { "child-a": 0 };
  equal((await free.create(["child-a"], (await quote(free, ["child-a"])).versions)).status, 200);
});

Deno.test("an unmatched age rejects the child and the complete creation batch before writes", async () => {
  const context = fixture();
  context.db.prices["child-b"] = null;
  const quoted = await quote(context);
  equal(quoted.results.map((row) => row.eligible), [true, false]);
  assert(quoted.results[1].reason?.includes("categoria") || quoted.results[1].reason?.includes("categorie"), "Explain missing price category");
  equal((await context.create(undefined, quoted.versions)).status, 409);
  equal(context.db.attempts, []);
});

Deno.test("RPC failures return 500 from both endpoints before any creation writes", async () => {
  const context = fixture();
  context.db.rpcErrorChild = "child-b";
  equal((await context.validate()).status, 500);
  equal((await context.create()).status, 500);
  equal(context.db.attempts, []);
});

Deno.test("foreign children are hidden and excluded from pricing, and creation is forbidden", async () => {
  const context = fixture();
  context.db.tables.children[1].parent_id = "other-parent";
  const quoted = await quote(context);
  equal([quoted.results[1].eligible, quoted.results[1].name, quoted.results[1].amount], [false, "—", undefined]);
  equal(context.db.rpcCalls.map((call) => call.childId), ["child-a"]);
  equal((await context.create(undefined, quoted.versions)).status, 403);
  equal(context.db.attempts, []);
});

Deno.test("a missing child rejects the complete creation request without partial enrollment", async () => {
  const context = fixture();
  const ids = ["child-a", "missing"];
  const quoted = await quote(context, ids);
  equal(quoted.results[1].eligible, false);
  equal((await context.create(ids, quoted.versions)).status, 400);
  equal(context.db.attempts, []);
});

Deno.test("duplicate child IDs are rejected by both endpoints before pricing or writes", async () => {
  const context = fixture();
  equal((await context.validate(["child-a", "child-a"])).status, 400);
  equal((await context.create(["child-a", "child-a"])).status, 400);
  equal(context.db.rpcCalls, []);
  equal(context.db.attempts, []);
});

for (const status of ["SUCCEEDED", "REFUNDED"]) {
  Deno.test(`${status} payments are never repriced or reset`, async () => {
    const context = fixture();
    pending(context, status, "pi_existing");
    const original = structuredClone(context.db.tables.payments);
    const quoted = await quote(context, ["child-a"]);
    equal(quoted.results[0].eligible, false);
    equal((await context.create(["child-a"], quoted.versions)).status, 409);
    equal(context.db.tables.payments, original);
    equal(context.db.attempts, []);
    equal(context.db.rpcCalls, []);
  });
}

Deno.test("pending gateway payments preserve stored amounts despite changed camp pricing", async () => {
  const context = fixture();
  pending(context, "PENDING", "pi_existing");
  Object.assign(context.db.tables.camps[0], { deposit_mode: "FIXED", deposit_value: 2500 });
  const resumed = await (await context.validate(["child-a"])).json();
  equal([resumed.cardAvailable, resumed.results[0].depositAmount], [true, 0]);
  context.db.prices["child-a"] = 50000;
  const original = structuredClone(context.db.tables.payments);
  const quoted = await quote(context, ["child-a"]);
  equal(quoted.results[0].amount, 7000);
  const response = await context.create(["child-a"], quoted.versions);
  equal(response.status, 200);
  equal((await response.json()).prices, [{ childId: "child-a", amount: 7000, currency: "RON" }]);
  equal(context.db.tables.payments, original);
  equal(context.db.attempts, []);
  equal(context.db.rpcCalls, []);
});

Deno.test("pending payments without an accepted snapshot delegate fresh quote to the atomic transaction", async () => {
  const context = fixture();
  pending(context);
  const quoted = await quote(context, ["child-a"]);
  equal(quoted.results[0].amount, 12000);
  equal((await context.create(["child-a"], quoted.versions)).status, 200);
  equal(context.db.tables.payments[0].amount, 12000);
  equal(context.db.tables.enrollments.length, 1);
  equal(context.db.writes.length, 1);
  equal(context.db.batchCalls.length, 1);
  equal((context.db.batchCalls[0].p_quotes as Row[])[0].amount, 12000);
  equal(context.db.attempts, []);
});

for (const concurrentChange of ["payment succeeded", "intent attached"]) {
  Deno.test(`a concurrent ${concurrentChange} is rejected by the atomic persistence boundary with 409`, async () => {
    const context = fixture();
    pending(context);
    const quoted = await quote(context, ["child-a"]);
    context.db.beforePaymentUpdate = () => {
      if (concurrentChange === "payment succeeded") context.db.tables.payments[0].status = "SUCCEEDED";
      else context.db.tables.payments[0].gateway_txn_id = "pi_concurrent";
    };
    equal((await context.create(["child-a"], quoted.versions)).status, 409);
    equal(context.db.tables.payments[0].amount, 7000);
    equal(context.db.writes, []);
    equal(context.db.batchCalls.length, 1);
  });
}

Deno.test("a changed price version rejects the entire batch before any mutation", async () => {
  const context = fixture();
  const quoted = await quote(context);
  context.db.prices["child-b"] = 19000;
  const response = await context.create(undefined, quoted.versions);
  equal(response.status, 409);
  equal((await response.json()).code, "PRICE_CHANGED");
  equal(context.db.attempts, []);
});

Deno.test("missing price versions cannot bypass server quote confirmation", async () => {
  const context = fixture();
  const response = await context.create();
  equal(response.status, 409);
  equal((await response.json()).code, "PRICE_CHANGED");
  equal(context.db.attempts, []);
});

Deno.test("nonparent callers cannot validate or create enrollments", async () => {
  const context = fixture("COACH");
  equal((await context.validate()).status, 403);
  equal((await context.create()).status, 403);
  equal(context.db.rpcCalls, []);
  equal(context.db.attempts, []);
});

Deno.test("capacity read failures block validation and creation without writes", async () => {
  const context = fixture();
  context.db.tables.camps[0].capacity = 10;
  const quoted = await quote(context);
  context.db.capacityError = true;
  equal((await context.validate()).status, 500);
  equal((await context.create(undefined, quoted.versions)).status, 500);
  equal(context.db.attempts, []);
});

for (const kind of ["COURSE", "ACTIVITY", "CAMP"]) {
  for (const currency of ["RON", "EUR"]) {
    for (const paymentMethod of ["CARD", "CASH"]) {
      Deno.test(`${kind} ${currency} ${paymentMethod} confirms authoritative RON and records source pricing`, async () => {
        const quantity = kind === "COURSE" ? 3 : 1;
        const context = fixture("PARENT", kind, quantity);
        const table = kind === "ACTIVITY" ? "activities" : `${kind.toLowerCase()}s`;
        Object.assign(context.db.tables[table][0], { currency, eur_ron_rate_micros: currency === "EUR" ? 5123456 : null });
        const quoted = await quote(context);
        const response = await context.create(undefined, quoted.versions, {
          paymentMethod, amount: 1, currency: "USD", eurRonRateMicros: 1, pricingSnapshot: { amount: 1 },
        });
        equal(response.status, 200);
        const units = kind === "COURSE" ? [1500, 1500] : kind === "ACTIVITY" ? [2500, 2500] : [12000, 18000];
        for (let i = 0; i < 2; i++) {
          const expected = currency === "RON" ? units[i] * quantity : Math.floor((units[i] * quantity * 5123456 + 500000) / 1000000);
          const payment = context.db.tables.payments[i];
          const snapshot = payment.pricing_snapshot as PriceSnapshot;
          equal([payment.amount, payment.currency, snapshot.sourceUnitAmount, snapshot.sourceCurrency, snapshot.quantity],
            [expected, "RON", units[i], currency, quantity]);
          equal(snapshot, quoted.results[i].pricingSnapshot);
        }
      });
    }
  }

  Deno.test(`${kind} refuses missing or changed versions before writes`, async () => {
    const context = fixture("PARENT", kind);
    equal((await context.create()).status, 409);
    const quoted = await quote(context);
    const table = kind === "ACTIVITY" ? "activities" : `${kind.toLowerCase()}s`;
    Object.assign(context.db.tables[table][0], { currency: "EUR", eur_ron_rate_micros: 5000000 });
    const response = await context.create(undefined, quoted.versions);
    equal(response.status, 409);
    equal((await response.json()).code, "PRICE_CHANGED");
    equal(context.db.attempts, []);
  });

  Deno.test(`${kind} rejects invalid EUR rates on validation and creation`, async () => {
    for (const rate of [null, 0, -1, 5.12, "5.12"]) {
      const context = fixture("PARENT", kind);
      const table = kind === "ACTIVITY" ? "activities" : `${kind.toLowerCase()}s`;
      Object.assign(context.db.tables[table][0], { currency: "EUR", eur_ron_rate_micros: rate });
      equal((await context.validate()).status, 500);
      equal((await context.create()).status, 500);
      equal(context.db.attempts, []);
    }
  });

  Deno.test(`${kind} retry preserves accepted pricing with or without a gateway after organizer edits`, async () => {
    const context = fixture("PARENT", kind);
    const quoted = await quote(context);
    equal((await context.create(undefined, quoted.versions)).status, 200);
    const table = kind === "ACTIVITY" ? "activities" : `${kind.toLowerCase()}s`;
    Object.assign(context.db.tables[table][0], { currency: "EUR", eur_ron_rate_micros: 7500000, price: 55555, price_per_session: 9999 });
    context.db.prices = { "child-a": 55555, "child-b": 99999 };
    for (const gateway of [null, "pi_saved"]) {
      for (const payment of context.db.tables.payments) payment.gateway_txn_id = gateway;
      const original = structuredClone(context.db.tables.payments);
      context.db.attempts = [];
      const repeated = await quote(context);
      equal(repeated.versions, quoted.versions);
      equal((await context.create(undefined, repeated.versions)).status, 200);
      equal(context.db.tables.payments, original);
      equal(context.db.attempts, []);
    }
  });

  Deno.test(`${kind} rejects processed payments and foreign children before writes`, async () => {
    for (const status of ["SUCCEEDED", "REFUNDED"]) {
      const context = fixture("PARENT", kind);
      const quoted = await quote(context);
      equal((await context.create(undefined, quoted.versions)).status, 200);
      context.db.tables.payments[0].status = status;
      context.db.attempts = [];
      equal((await context.create(undefined, quoted.versions)).status, 409);
      equal(context.db.attempts, []);
    }
    const context = fixture("PARENT", kind);
    context.db.tables.children[0].parent_id = "stranger";
    const quoted = await quote(context);
    equal(quoted.results[0].name, "—");
    equal(quoted.results[0].pricingSnapshot, undefined);
    equal((await context.create(undefined, quoted.versions)).status, 403);
    equal(context.db.attempts, []);
  });
}

Deno.test("course package changes require reconfirmation and cannot reprice an accepted snapshot", async () => {
  const context = fixture("PARENT", "COURSE", 3);
  const quoted = await quote(context);
  equal((await context.create(undefined, quoted.versions, { sessionPackageSize: 4 })).status, 409);
  equal(context.db.attempts, []);
  equal((await context.create(undefined, quoted.versions)).status, 200);
  const original = structuredClone(context.db.tables.payments);
  equal((await context.create(undefined, quoted.versions, { sessionPackageSize: 4 })).status, 409);
  equal(context.db.tables.payments, original);
});

Deno.test("invalid package counts are rejected by both endpoints", async () => {
  for (const kind of ["COURSE", "ACTIVITY", "CAMP"]) {
    const context = fixture("PARENT", kind);
    for (const sessionPackageSize of [null, 0, -1, 1.5, "2", Number.MAX_SAFE_INTEGER + 1]) {
      equal((await context.validate(undefined, { sessionPackageSize })).status, 400);
      equal((await context.create(undefined, {}, { sessionPackageSize })).status, 400);
    }
    equal(context.db.attempts, []);
  }
});

Deno.test("a changed rate invalidates confirmation even if rounding leaves the RON amount unchanged", async () => {
  const context = fixture("PARENT", "ACTIVITY");
  Object.assign(context.db.tables.activities[0], { price: 1, currency: "EUR", eur_ron_rate_micros: 5000000 });
  const quoted = await quote(context);
  context.db.tables.activities[0].eur_ron_rate_micros = 5000001;
  equal((await context.create(undefined, quoted.versions)).status, 409);
  equal(context.db.attempts, []);
});

for (const status of ["PENDING", "FAILED", "CANCELLED"]) {
  Deno.test(`accepted ${status} cash payment retries by card with new billing and unchanged pricing`, async () => {
    const context = fixture();
    const quoted = await quote(context);
    equal((await context.create(undefined, quoted.versions, { paymentMethod: "CASH" })).status, 200);
    for (const payment of context.db.tables.payments) {
      payment.status = status;
      payment.gateway_txn_id = null;
    }
    const snapshots = context.db.tables.payments.map((row) => structuredClone(row.pricing_snapshot));
    const billingDetails = { name: "Test Parent", email: "parent@example.test", addressLine1: "Test", city: "Test", postalCode: "123" };
    equal((await context.create(undefined, quoted.versions, { billingDetails })).status, 200);
    equal(context.db.tables.payments.map((row) => [row.method, row.status, row.billing_name]),
      [["CARD", "PENDING", "Test Parent"], ["CARD", "PENDING", "Test Parent"]]);
    equal(context.db.tables.payments.map((row) => row.pricing_snapshot), snapshots);
  });
}

Deno.test("concurrent snapshot retry cannot overwrite a processed payment", async () => {
  const context = fixture();
  const quoted = await quote(context);
  equal((await context.create(undefined, quoted.versions, { paymentMethod: "CASH" })).status, 200);
  for (const payment of context.db.tables.payments) payment.gateway_txn_id = null;
  context.db.beforePaymentUpdate = () => { context.db.tables.payments[0].status = "SUCCEEDED"; };
  equal((await context.create(undefined, quoted.versions)).status, 409);
  equal(context.db.tables.payments[0].status, "SUCCEEDED");
  equal(context.db.tables.payments[0].method, "CASH");
});

Deno.test("a partially paid batch returns existing paid ids without another enrollment or payment", async () => {
  const context = fixture();
  const quoted = await quote(context);
  const original = await (await context.create(undefined, quoted.versions)).json();
  context.db.tables.enrollments[0].status = "ACTIVE";
  Object.assign(context.db.tables.payments[0], { status: "SUCCEEDED", gateway_txn_id: "pi_paid" });
  const before = structuredClone(context.db.tables);
  const replay = await context.create(undefined, quoted.versions);
  equal(replay.status, 200);
  const replayed = await replay.json();
  equal([...replayed.enrollmentIds].sort(), [...original.enrollmentIds].sort());
  equal(context.db.tables, before);
});

Deno.test("camp validation quotes a dedicated adult tariff without counting it as a requested child seat", async () => {
  const context = fixture();
  context.db.adultPrice = { amount: 15000, currency: "RON", eur_ron_rate_micros: null };
  const response = await context.validate(["child-a"]);
  equal(response.status, 200);
  const body = await response.json() as { results: ChildQuote[]; adult: { amount: number; eligible: boolean; adultProfileId: string }; capacity: { requested: number } };
  equal(body.adult.adultProfileId, "parent");
  equal([body.adult.eligible, body.adult.amount], [true, 15000]);
  equal(body.capacity.requested, 1);
  equal(context.db.rpcCalls.map((call) => call.childId), ["child-a"]);
});

Deno.test("a parent can enroll themselves alone when the camp has an adult tariff", async () => {
  const context = fixture();
  context.db.adultPrice = { amount: 15000, currency: "RON", eur_ron_rate_micros: null };
  const validated = await (await context.validate([])).json() as { adult: { priceVersion: string } };
  const response = await context.create([], { parent: validated.adult.priceVersion }, { includeSelf: true });
  equal(response.status, 200);
  const body = await response.json();
  equal(body.prices, [{ adultProfileId: "parent", amount: 15000, currency: "RON" }]);
  equal(context.db.tables.enrollments[0].adult_profile_id, "parent");
  equal(context.db.tables.enrollments[0].child_id, null);
  equal(context.db.rpcCalls, []);
  Object.assign(context.db.tables.camps[0], { deposit_mode: "PERCENT", deposit_value: 20 });
  const resumedAdult = await (await context.validate([])).json();
  equal([resumedAdult.cardAvailable, resumedAdult.adult.depositAmount, resumedAdult.adult.priceVersion],
    [true, 0, validated.adult.priceVersion]);
});

Deno.test("a parent can enroll a child and themselves in one camp batch", async () => {
  const context = fixture();
  context.db.adultPrice = { amount: 15000, currency: "RON", eur_ron_rate_micros: null };
  const quoted = await quote(context, ["child-a"]);
  const validated = await (await context.validate(["child-a"])).json() as { adult: { priceVersion: string } };
  const response = await context.create(["child-a"], { ...quoted.versions, parent: validated.adult.priceVersion }, { includeSelf: true });
  equal(response.status, 200);
  const body = await response.json();
  equal(body.enrollmentIds.length, 2);
  equal(context.db.tables.enrollments.map((row) => [row.child_id, row.adult_profile_id]), [["child-a", null], [null, "parent"]]);
});

Deno.test("cash creation refuses a second adult seat for the same parent", async () => {
  const context = fixture();
  context.db.adultPrice = { amount: 15000, currency: "RON", eur_ron_rate_micros: null };
  context.db.tables.enrollments.push({ id: "adult-1", child_id: null, adult_profile_id: "parent", kind: "CAMP", entity_id: "camp", status: "PENDING" });
  const validated = await (await context.validate([])).json() as { adult: { priceVersion?: string; eligible: boolean } };
  equal(validated.adult.eligible, true);
  equal((await context.create([], { parent: validated.adult.priceVersion ?? "" }, { includeSelf: true, paymentMethod: "CASH" })).status, 409);
  equal(context.db.tables.enrollments.length, 1);
});

Deno.test("courses and activities reject includeSelf before pricing", async () => {
  for (const kind of ["COURSE", "ACTIVITY"]) {
    const context = fixture("PARENT", kind);
    equal((await context.validate(["child-a"], { includeSelf: true })).status, 400);
    equal((await context.create(["child-a"], {}, { includeSelf: true })).status, 400);
    equal(context.db.rpcCalls, []);
    equal(context.db.attempts, []);
  }
});

Deno.test("atomic persistence failures propagate authorization and price conflicts without partial client writes", async () => {
  for (const [code, status, details] of [["42501", 403, undefined], ["23514", 409, "PRICE_CHANGED"], ["08006", 500, undefined]] as const) {
    const context = fixture();
    const quoted = await quote(context);
    context.db.batchError = { code, message: "Atomic rejection", details };
    const response = await context.create(undefined, quoted.versions);
    equal(response.status, status);
    if (details) equal((await response.json()).code, details);
    equal(context.db.tables.enrollments, []);
    equal(context.db.tables.payments, []);
    equal(context.db.attempts, []);
  }
});

Deno.test("an enrollment without rules records the terms version, its hash and the client's version", async () => {
  const context = fixture();
  const quoted = await quote(context);
  const response = await context.create(undefined, quoted.versions, { acceptance: { termsVersion: TERMS_VERSION, rulesFingerprint: "none" } });
  equal(response.status, 200);
  equal(context.db.batchCalls[0].p_acceptance, {
    termsVersion: TERMS_VERSION, termsSha256: TERMS_SHA256, clientTermsVersion: TERMS_VERSION,
    rulesSource: null, rulesFilePath: null, rulesFileName: null, rulesSha256: null,
  });
});

Deno.test("a request without a known terms version is refused before any write", async () => {
  const context = fixture();
  const quoted = await quote(context);
  for (const acceptance of [undefined, {}, { termsVersion: null }, { termsVersion: 1.6 }, { termsVersion: "1.3" }, { termsVersion: "1.5" }, { termsVersion: "1.6 " }]) {
    const response = await context.create(undefined, quoted.versions, { acceptance });
    equal(response.status, 409);
    const body = await response.json();
    equal(body.code, "TERMS_CHANGED");
    equal(body.error, "Termenii s-au actualizat. Reîncarcă pagina, citește-i și confirmă din nou.");
  }
  equal(context.db.batchCalls, []);
});

Deno.test("each accepted terms version is saved with the hash of its archived text", async () => {
  for (const [termsVersion, termsSha256] of ACCEPTED_TERMS) {
    const context = fixture();
    const quoted = await quote(context);
    equal((await context.create(undefined, quoted.versions, { acceptance: { termsVersion, termsSha256: "0".repeat(64), rulesFingerprint: "none" } })).status, 200);
    const saved = context.db.batchCalls[0].p_acceptance as Row;
    equal([saved.termsVersion, saved.termsSha256, saved.clientTermsVersion], [termsVersion, termsSha256, termsVersion]);
    const text = await Deno.readTextFile(new URL(`../../docs/legal/termeni-${termsVersion}.txt`, import.meta.url));
    equal(await sha256Hex(text.replace(/\s+/g, " ").trim()), termsSha256);
  }
  equal([...ACCEPTED_TERMS.keys()], ["1.6", "1.4"]);
});

Deno.test("a camp with a deposit requires the current terms", async () => {
  const context = fixture();
  Object.assign(context.db.tables.camps[0], { deposit_mode: "PERCENT", deposit_value: 30 });
  const quoted = await quote(context);
  const submit = (termsVersion: string) => context.create(undefined, quoted.versions, { paymentMethod: "CASH", acceptance: { termsVersion } });
  const old = await submit("1.4");
  equal(old.status, 409);
  equal((await old.json()).code, "TERMS_CHANGED");
  equal(context.db.batchCalls, []);
  equal((await submit(TERMS_VERSION)).status, 200);
});

Deno.test("an offer deleted during enrollment is reported as unavailable, a failed read is not", async () => {
  for (const [kind, table] of [["CAMP", "camps"], ["COURSE", "courses"], ["ACTIVITY", "activities"]] as const) {
    const context = fixture("PARENT", kind);
    const quoted = await quote(context);
    context.db.batchError = { code: "P0002", message: "Oferta nu a fost găsită." };
    const late = await context.create(undefined, quoted.versions);
    equal([late.status, await late.json()], [409, { error: "Oferta nu mai este disponibilă.", code: "OFFER_UNAVAILABLE" }]);
    const row = context.db.tables[table].pop()!;
    const gone = await context.create(undefined, quoted.versions);
    equal([gone.status, await gone.json()], [409, { error: "Oferta nu mai este disponibilă.", code: "OFFER_UNAVAILABLE" }]);
    context.db.tables[table].push(row, structuredClone(row));
    const failed = await context.create(undefined, quoted.versions);
    equal([failed.status, await failed.json()], [500, { error: "Nu am putut citi oferta. Reîncearcă." }]);
    const empty = { from: () => ({ select: () => ({ eq: () => ({ maybeSingle: () => Promise.resolve({ data: null, error: null }) }) }) }) };
    const broken = { from: () => ({ select: () => ({ eq: () => ({ maybeSingle: () => Promise.resolve({ data: null, error: { message: "x" } }) }) }) }) };
    for (const [db, status, error] of [[empty, 409, "Oferta nu mai este disponibilă."], [broken, 500, "Nu am putut citi regulamentul ofertei. Reîncearcă."]] as const) {
      const response = await buildCheckoutAcceptance(db as never, kind, "x", { termsVersion: TERMS_VERSION }).catch((value) => value) as Response;
      equal([response.status, (await response.json()).error], [status, error]);
    }
  }
});

Deno.test("a camp with rules only as text records them", async () => {
  const context = fixture();
  context.db.tables.camps[0].rules = "  Regulament tabără  ";
  const quoted = await quote(context);
  equal((await context.create(undefined, quoted.versions, { acceptance: { termsVersion: "1.4", rulesFingerprint: await rulesFingerprint(null, "Regulament tabără") } })).status, 200);
  const acceptance = context.db.batchCalls[0].p_acceptance as Row;
  equal([acceptance.rulesText, acceptance.rulesTextSha256], ["Regulament tabără", acceptance.rulesSha256]);
  equal(acceptance.rulesSource, "TEXT");
  equal(acceptance.rulesSha256, await sha256Hex("Regulament tabără"));
});

Deno.test("a rules file is hashed from its stored bytes and wins over the rules text", async () => {
  const context = fixture("PARENT", "COURSE");
  Object.assign(context.db.tables.courses[0], { rules_file_storage_path: "club/curs/regulament.pdf", rules_file_name: "regulament.pdf" });
  context.db.files["course-rules/club/curs/regulament.pdf"] = "%PDF regulament";
  const quoted = await quote(context);
  const response = await context.create(undefined, quoted.versions, {
    acceptance: { termsVersion: TERMS_VERSION, rulesFingerprint: await rulesFingerprint("club/curs/regulament.pdf", null) },
  });
  equal(response.status, 200);
  const acceptance = context.db.batchCalls[0].p_acceptance as Row;
  equal(acceptance.rulesSource, "FILE");
  equal(acceptance.rulesFilePath, "club/curs/regulament.pdf");
  equal(acceptance.rulesFileName, "regulament.pdf");
  equal(acceptance.rulesSha256, await sha256Hex("%PDF regulament"));
  equal(context.db.downloads, ["course-rules/club/curs/regulament.pdf"]);
});

Deno.test("an outdated terms version or changed rules reject the batch before any write", async () => {
  const context = fixture();
  context.db.tables.camps[0].rules = "Regulament nou";
  const quoted = await quote(context);
  const terms = await context.create(undefined, quoted.versions, { acceptance: { termsVersion: "0.9", rulesFingerprint: "none" } });
  equal(terms.status, 409);
  equal((await terms.json()).code, "TERMS_CHANGED");
  const rules = await context.create(undefined, quoted.versions, { acceptance: { termsVersion: TERMS_VERSION, rulesFingerprint: "none" } });
  equal(rules.status, 409);
  equal((await rules.json()).code, "RULES_CHANGED");
  equal(context.db.batchCalls, []);
  equal(context.db.attempts, []);
});

Deno.test("an unreadable rules file blocks the enrollment instead of recording unverified consent", async () => {
  const context = fixture("PARENT", "ACTIVITY");
  Object.assign(context.db.tables.activities[0], { rules_file_storage_path: "club/act/regulament.pdf", rules_file_name: "regulament.pdf" });
  const quoted = await quote(context);
  equal((await context.create(undefined, quoted.versions)).status, 503);
  equal(context.db.batchCalls, []);
});

Deno.test("an offer whose owner has no subscription access refuses new participants on both endpoints", async () => {
  for (const kind of ["CAMP", "COURSE", "ACTIVITY"]) {
    const context = fixture("PARENT", kind);
    context.db.offerAccess = false;
    const validation = await context.validate();
    equal(validation.status, 200);
    const body = await validation.json() as { results: ChildQuote[] };
    equal(body.results.map((row) => [row.eligible, row.reason]), [
      [false, "Această ofertă nu primește înscrieri momentan."],
      [false, "Această ofertă nu primește înscrieri momentan."],
    ]);
    for (const paymentMethod of ["CARD", "CASH"]) {
      const response = await context.create(undefined, {}, { paymentMethod });
      equal(response.status, 409);
      equal(await response.json(), { error: "Această ofertă nu primește înscrieri momentan.", code: "SUBSCRIPTION_INACTIVE" });
    }
    equal(context.db.accessChecks[0], { p_kind: kind, p_entity_id: kind.toLowerCase() });
    equal(context.db.batchCalls, []);
    equal(context.db.attempts, []);
  }
});

Deno.test("an existing unpaid enrollment can still be paid after the owner loses access", async () => {
  const context = fixture();
  pending(context, "PENDING", "pi_existing");
  context.db.offerAccess = false;
  const quoted = await quote(context, ["child-a"]);
  equal(quoted.results[0].eligible, true);
  const response = await context.create(["child-a"], quoted.versions);
  equal(response.status, 200);
  equal((await response.json()).prices, [{ childId: "child-a", amount: 7000, currency: "RON" }]);
});

Deno.test("the database refusal for an offer without access keeps its code", async () => {
  const context = fixture();
  const quoted = await quote(context);
  context.db.batchError = { code: "23514", message: "Această ofertă nu primește înscrieri momentan.", details: "SUBSCRIPTION_INACTIVE" };
  const response = await context.create(undefined, quoted.versions);
  equal(response.status, 409);
  equal(await response.json(), { error: "Această ofertă nu primește înscrieri momentan.", code: "SUBSCRIPTION_INACTIVE" });
});

for (const [kind, table] of [["COURSE", "courses"], ["ACTIVITY", "activities"]] as const) {
  Deno.test(`${kind} has no upper age bound when the maximum is blank`, async () => {
    const context = fixture("PARENT", kind);
    const year = Number(bucharestToday(new Date()).slice(0, 4));
    Object.assign(context.db.tables[table][0], { age_from: null, age_to: null });
    context.db.tables.children[0].birth_date = `${year - 26}-01-01`;
    context.db.tables.children[1].birth_date = `${year - 40}-01-01`;

    const { results, versions } = await quote(context);
    equal(results.map((result) => result.eligible), [true, true]);
    equal((await context.create(undefined, versions, { paymentMethod: "CASH" })).status, 200);
    equal(context.db.tables.enrollments.map((row) => row.child_id).sort(), ["child-a", "child-b"]);
  });

  Deno.test(`${kind} keeps an adult maximum set by the organizer`, async () => {
    const context = fixture("PARENT", kind);
    const year = Number(bucharestToday(new Date()).slice(0, 4));
    Object.assign(context.db.tables[table][0], { age_from: 18, age_to: 40 });
    context.db.tables.children[0].birth_date = `${year - 40}-01-01`;
    context.db.tables.children[1].birth_date = `${year - 41}-01-01`;

    const { results, versions } = await quote(context);
    equal(results.map((result) => result.eligible), [true, false]);
    equal(results[1].reason, "Vârsta maximă pentru Copil B este de 40 de ani.");
    for (const paymentMethod of ["CARD", "CASH"]) {
      const rejected = await context.create(undefined, versions, { paymentMethod });
      equal(rejected.status, 400);
      equal((await rejected.json()).error, results[1].reason);
      equal(context.db.attempts, []);
    }

    equal((await context.create(["child-a"], versions)).status, 200);
    equal(context.db.tables.enrollments.map((row) => row.child_id), ["child-a"]);
  });

  Deno.test(`${kind} keeps the configured limits and requires a stored birth date`, async () => {
    const context = fixture("PARENT", kind);
    const year = Number(bucharestToday(new Date()).slice(0, 4));
    Object.assign(context.db.tables[table][0], { age_from: 7, age_to: 12 });
    const cases = [
      { birthDate: `${year - 6}-01-01`, reason: "Vârsta minimă pentru Copil A este de 7 ani." },
      { birthDate: `${year - 13}-01-01`, reason: "Vârsta maximă pentru Copil A este de 12 ani." },
      { birthDate: null, reason: "Data nașterii pentru Copil A lipsește sau nu este validă." },
      { birthDate: `${year + 1}-01-01`, reason: "Data nașterii pentru Copil A lipsește sau nu este validă." },
    ];
    for (const { birthDate, reason } of cases) {
      context.db.tables.children[0].birth_date = birthDate;
      const { results } = await quote(context, ["child-a"]);
      equal(results.map((result) => [result.eligible, result.reason]), [[false, reason]]);
      const rejected = await context.create(["child-a"]);
      equal(rejected.status, 400);
      equal((await rejected.json()).error, reason);
      equal(context.db.attempts, []);
    }

    context.db.tables.children[0].birth_date = `${year - 12}-01-01`;
    const { results, versions } = await quote(context, ["child-a"]);
    equal(results[0].eligible, true);
    equal((await context.create(["child-a"], versions, { paymentMethod: "CASH" })).status, 200);
  });
}

Deno.test("the birthday after the maximum is the first ineligible day; a blank maximum has no cap", () => {
  const range = { age_from: null, age_to: 25 };
  const participant = { name: "Copil A", birth_date: "2000-12-14" };
  equal(enrollmentAgeReason(range, participant, "2026-12-13"), null);
  equal(enrollmentAgeReason(range, participant, "2026-12-14"), "Vârsta maximă pentru Copil A este de 25 de ani.");
  equal(enrollmentAgeReason({ age_from: null, age_to: null }, { name: "Adult", birth_date: "1950-01-01" }, "2026-12-14"), null);
});

Deno.test("camp acceptance binds both versions and rejects replacement under the same name", async () => {
  const c = fixture();
  const path = "camp/v2.pdf";
  const text = "Regulament nou";
  Object.assign(c.db.tables.camps[0], { rules: "  " + text + "\n", rules_file_storage_path: path, rules_file_name: "reguli.pdf" });
  c.db.files["camp-rules/" + path] = "%PDF versiunea 2";
  const { versions } = await quote(c);
  const submit = (rulesFingerprint?: string) => c.create(undefined, versions,
    { acceptance: { termsVersion: TERMS_VERSION, rulesFingerprint } });
  for (const fp of [undefined, "file:" + path, await rulesFingerprint("camp/v1.pdf", text),
    await rulesFingerprint(path, "Regulament vechi"), await rulesFingerprint(null, text)]) {
    const response = await submit(fp);
    equal(response.status, 409);
    equal((await response.json()).code, "RULES_CHANGED");
  }
  equal(c.db.batchCalls, []);
  const hash = await sha256Hex(text);
  equal((await submit("file:" + path + "|text:" + hash)).status, 200);
  const proof = c.db.batchCalls[0].p_acceptance as Row;
  equal([proof.rulesText, proof.rulesTextSha256, proof.rulesFileName, proof.rulesFilePath, proof.rulesSha256],
    [text, hash, "reguli.pdf", path, await sha256Hex("%PDF versiunea 2")]);
});

Deno.test("file-only camp keeps its original fingerprint", async () => {
  const c = fixture();
  Object.assign(c.db.tables.camps[0], { rules: "  ", rules_file_storage_path: "camp/v1", rules_file_name: "rules.pdf" });
  c.db.files["camp-rules/camp/v1"] = "v1";
  const { versions } = await quote(c);
  equal((await c.create(undefined, versions, { acceptance: { termsVersion: TERMS_VERSION, rulesFingerprint: "file:camp/v1" } })).status, 200);
  equal((c.db.batchCalls[0].p_acceptance as Row).rulesSha256, await sha256Hex("v1"));
});

Deno.test("camp deposits bind the quote, exclude free seats and reject card creation", async () => {
  const context = fixture();
  const camp = context.db.tables.camps[0];
  Object.assign(camp, { deposit_mode: "PERCENT", deposit_value: 25, currency: "EUR", eur_ron_rate_micros: 5123456 });
  context.db.prices = { "child-a": 10002, "child-b": 0 };
  context.db.adultPrice = { amount: 10002, currency: "EUR", eur_ron_rate_micros: 5123456 };
  const data = await (await context.validate()).json();
  equal([data.cardAvailable, data.results[0].depositAmount, data.results[1].depositAmount, data.adult.depositAmount],
    [false, 12814, 0, 12814]);
  const { versions } = await quote(context);
  equal((await context.create(undefined, versions)).status, 409);
  camp.deposit_value = 30;
  equal((await context.create(undefined, versions, { paymentMethod: "CASH" })).status, 409);
  equal(context.db.attempts.length, 0);
  const updated = await quote(context);
  equal((await context.create(undefined, updated.versions, { paymentMethod: "CASH" })).status, 200);
});

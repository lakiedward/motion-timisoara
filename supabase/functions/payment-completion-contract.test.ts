import type { SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2";
import type Stripe from "https://esm.sh/stripe@14?target=deno";
import { cashPaymentHandler } from "./mark-cash-paid/handler.ts";
import { paymentWebhookHandler } from "./stripe-webhook/handler.ts";
import type { SettlementLine, SettlementResult } from "./_shared/stripe-fee-settlement.ts";
import { withCors } from "./_shared/cors.ts";

function equal(actual: unknown, expected: unknown) {
  if (JSON.stringify(actual) !== JSON.stringify(expected)) {
    throw new Error(
      `Expected ${JSON.stringify(expected)}, received ${JSON.stringify(actual)}`,
    );
  }
}

function database(
  kind = "COURSE",
  role = "COACH",
  own = true,
  clubOwner = own ? "actor" : "foreign",
) {
  const calls: { name: string; args: Record<string, unknown> }[] = [];
  const payment = {
    id: "payment",
    amount: 50000,
    currency: "RON",
    method: "CASH",
    enrollment: { kind, entity_id: "offer" },
  };
  const rows: Record<string, Record<string, unknown> | null> = {
    payments: payment,
    courses: { coach_id: own ? "actor" : "foreign", club_id: "club" },
    activities: { coach_id: own ? "actor" : "foreign", club_id: "club" },
    camps: { coach_id: own ? "actor" : "foreign", club_id: "club" },
    competitions: { coach_id: own ? "actor" : "foreign", club_id: "club" },
    clubs: { owner_user_id: clubOwner },
    enrollments: null,
  };
  let failedTable: string | null = null;
  let rpcError = false;
  const client = {
    from(table: string) {
      const filters: [string, unknown][] = [];
      return {
        select() {
          return this;
        },
        eq(column: string, value: unknown) {
          filters.push([column, value]);
          return this;
        },
        single() {
          const expected = table === "payments" ? "payment" : table === "clubs" ? "club" : "offer";
          if (table !== "enrollments") equal(filters, [["id", expected]]);
          return Promise.resolve({
            data: failedTable === table ? null : rows[table],
            error: failedTable === table ? { message: "offline" } : null,
          });
        },
      };
    },
    rpc(name: string, args: Record<string, unknown>) {
      calls.push({ name, args });
      return Promise.resolve({
        data: rpcError ? null : {
          changed: false,
          status: "SUCCEEDED",
          enrollmentId: "enrollment",
          sessionsAdded: 0,
        },
        error: rpcError ? { message: "offline" } : null,
      });
    },
  };
  return {
    db: client as unknown as SupabaseClient,
    calls,
    payment,
    getUser: () => Promise.resolve({ id: "actor" }),
    getUserRole: () => Promise.resolve(role),
    failTable: (table: string) => {
      failedTable = table;
    },
    failRpc: () => {
      rpcError = true;
    },
  };
}

const cashRequest = () =>
  new Request("http://local/mark-cash-paid", {
    method: "POST",
    body: JSON.stringify({ paymentId: "payment" }),
  });

for (const role of ["COACH", "CLUB", "ADMIN"]) {
  for (const kind of ["COURSE", "ACTIVITY", "CAMP", "COMPETITION"]) {
    Deno.test(
      `cash confirmation: ${role} can confirm owned ${kind} without reading current price`,
      async () => {
        const services = database(kind, role);
        const response = await cashPaymentHandler(services)(cashRequest());
        equal(response.status, 200);
        equal(services.calls, [
          {
            name: "apply_enrollment_payment_result",
            args: {
              p_payment_id: "payment",
              p_result: "SUCCEEDED",
              p_amount: 50000,
              p_currency: "RON",
              p_method: "CASH",
              p_gateway_id: null,
            },
          },
        ]);
      },
    );
    if (role !== "ADMIN") {
      Deno.test(
        `cash confirmation: ${role} cannot confirm foreign ${kind}`,
        async () => {
          const services = database(kind, role, false);
          equal(
            (await cashPaymentHandler(services)(cashRequest())).status,
            403,
          );
          equal(services.calls.length, 0);
        },
      );
    }
  }
}

for (const kind of ["COURSE", "ACTIVITY", "CAMP", "COMPETITION"]) {
  Deno.test(
    `cash confirmation: a COACH who owns the club confirms another coach's club ${kind}`,
    async () => {
      const services = database(kind, "COACH", false, "actor");
      equal((await cashPaymentHandler(services)(cashRequest())).status, 200);
      equal(services.calls.length, 1);
    },
  );
}

Deno.test("cash confirmation: a CLUB keeps confirming by club ownership only", async () => {
  const services = database("COURSE", "CLUB", false, "actor");
  equal((await cashPaymentHandler(services)(cashRequest())).status, 200);
  const coachOfOffer = database("COURSE", "CLUB", true, "foreign");
  equal((await cashPaymentHandler(coachOfOffer)(cashRequest())).status, 403);
  equal(coachOfOffer.calls.length, 0);
});

Deno.test("cash confirmation: a club owner lookup failure is not a pass", async () => {
  const services = database("COURSE", "COACH", false, "actor");
  services.failTable("clubs");
  equal((await cashPaymentHandler(services)(cashRequest())).status, 503);
  equal(services.calls.length, 0);
});

Deno.test("parent cannot use cash confirmation", async () => {
  const services = database("COURSE", "PARENT");
  equal((await cashPaymentHandler(services)(cashRequest())).status, 403);
  equal(services.calls.length, 0);
});

Deno.test(
  "cash endpoint refuses card payments and ownership read failures",
  async () => {
    const services = database();
    services.payment.method = "CARD";
    equal((await cashPaymentHandler(services)(cashRequest())).status, 400);
    services.payment.method = "CASH";
    services.failTable("courses");
    equal((await cashPaymentHandler(services)(cashRequest())).status, 503);
    equal(services.calls.length, 0);
  },
);

Deno.test(
  "cash confirmation cannot return success after transaction failure",
  async () => {
    const services = database();
    services.failRpc();
    const response = await withCors(cashPaymentHandler(services))(
      cashRequest(),
    );
    equal(response.status, 500);
  },
);

function webhook(
  db: SupabaseClient,
  type = "payment_intent.succeeded",
  receivedAmount = 50000,
  settlement: () => Promise<SettlementResult> = () => Promise.resolve("settled"),
) {
  let verified = 0;
  const settled: SettlementLine[][] = [];
  const handler = paymentWebhookHandler({
    db,
    sessionForIntent: () => Promise.resolve(null),
    settleFee: (_intent, lines) => {
      settled.push(lines);
      return settlement();
    },
    verifyEvent: async (body, signature) => {
      equal(body, "raw-event");
      verified++;
      if (signature !== "valid") throw new Error("Invalid signature");
      return {
        type,
        data: {
          object: {
            id: "pi_accepted",
            metadata: { paymentId: "payment" },
            amount: 50000,
            amount_received: receivedAmount,
            currency: "ron",
          },
        },
      } as unknown as Stripe.Event;
    },
  });
  return { handler, verified: () => verified, settled };
}

const webhookRequest = (signature?: string) =>
  new Request("http://local/stripe-webhook", {
    method: "POST",
    body: "raw-event",
    headers: signature ? { "stripe-signature": signature } : {},
  });

Deno.test(
  "webhook verifies the raw signature before touching payment state",
  async () => {
    const services = database();
    const receiver = webhook(services.db);
    equal((await receiver.handler(webhookRequest())).status, 400);
    equal(receiver.verified(), 0);
    equal((await receiver.handler(webhookRequest("invalid"))).status, 400);
    equal(receiver.verified(), 1);
    equal(services.calls.length, 0);
  },
);

for (
  const [type, outcome] of [
    ["payment_intent.succeeded", "SUCCEEDED"],
    ["payment_intent.payment_failed", "FAILED"],
  ]
) {
  Deno.test(
    `webhook delegates ${outcome} atomically with the exact gateway charge`,
    async () => {
      const services = database();
      const receiver = webhook(services.db, type);
      equal((await receiver.handler(webhookRequest("valid"))).status, 200);
      equal(services.calls, [
        {
          name: "apply_enrollment_payment_result",
          args: {
            p_payment_id: "payment",
            p_result: outcome,
            p_amount: 50000,
            p_currency: "RON",
            p_method: "CARD",
            p_gateway_id: "pi_accepted",
          },
        },
      ]);
    },
  );
}

Deno.test("a successful charge settles the exact Stripe fee after the payment is saved", async () => {
  const services = database();
  const receiver = webhook(services.db);
  equal((await receiver.handler(webhookRequest("valid"))).status, 200);
  equal(receiver.settled, [[{ paymentId: "payment", amount: 50000 }]]);
  const failed = webhook(database().db, "payment_intent.payment_failed");
  equal((await failed.handler(webhookRequest("valid"))).status, 200);
  equal(failed.settled.length, 0);
});

Deno.test("an unsettled Stripe fee keeps the saved payment and asks Stripe to retry", async () => {
  const pending = database();
  const waiting = webhook(pending.db, "payment_intent.succeeded", 50000, () => Promise.resolve("pending"));
  equal((await waiting.handler(webhookRequest("valid"))).status, 503);
  equal(pending.calls.length, 1);
  const broken = database();
  const failing = webhook(broken.db, "payment_intent.succeeded", 50000, () => Promise.reject(new Error("Stripe down")));
  equal((await failing.handler(webhookRequest("valid"))).status, 500);
  equal(broken.calls.length, 1);
  const platform = webhook(database().db, "payment_intent.succeeded", 50000, () => Promise.resolve("not_applicable"));
  equal((await platform.handler(webhookRequest("valid"))).status, 200);
});

Deno.test("webhook does not acknowledge a failed transaction", async () => {
  const services = database();
  services.failRpc();
  equal(
    (await webhook(services.db).handler(webhookRequest("valid"))).status,
    500,
  );
});

Deno.test(
  "webhook refuses a partial received amount and ignores unrelated events",
  async () => {
    const services = database();
    equal(
      (
        await webhook(services.db, "payment_intent.succeeded", 49999).handler(
          webhookRequest("valid"),
        )
      ).status,
      409,
    );
    equal(
      (
        await webhook(services.db, "customer.created").handler(
          webhookRequest("valid"),
        )
      ).status,
      200,
    );
    equal(services.calls.length, 0);
  },
);

function checkoutWebhook(rows: { id: string; amount: number; gateway_txn_id: string }[], session: string | null, amount = 70000) {
  const calls: Record<string, unknown>[] = [];
  const db = {
    from(table: string) {
      equal(table, "payments");
      let ids: string[] = [];
      return {
        select() { return this; },
        in(_column: string, values: string[]) {
          ids = values;
          return Promise.resolve({ data: rows.filter((row) => ids.includes(row.id)), error: null });
        },
      };
    },
    rpc(_name: string, args: Record<string, unknown>) {
      calls.push(args);
      return Promise.resolve({ data: { changed: false, status: "SUCCEEDED", enrollmentId: "e", sessionsAdded: 0 }, error: null });
    },
  } as unknown as SupabaseClient;
  const settled: SettlementLine[][] = [];
  const handler = paymentWebhookHandler({
    db,
    settleFee: (_intent, lines) => {
      settled.push(lines);
      return Promise.resolve("settled");
    },
    sessionForIntent: (id) => {
      equal(id, "pi_checkout");
      return Promise.resolve(session);
    },
    verifyEvent: () => Promise.resolve({
      type: "payment_intent.succeeded",
      data: { object: { id: "pi_checkout", metadata: { paymentIds: "a,b" }, amount, amount_received: amount, currency: "ron" } },
    } as unknown as Stripe.Event),
  });
  return { handler, calls, settled };
}

Deno.test("a Checkout payment confirms every child's payment with its own amount and the session id", async () => {
  const receiver = checkoutWebhook([
    { id: "a", amount: 40000, gateway_txn_id: "cs_order" },
    { id: "b", amount: 30000, gateway_txn_id: "cs_order" },
  ], "cs_order");
  equal((await receiver.handler(webhookRequest("valid"))).status, 200);
  equal(receiver.calls.map((args) => [args.p_payment_id, args.p_amount, args.p_gateway_id]), [
    ["a", 40000, "cs_order"],
    ["b", 30000, "cs_order"],
  ]);
  equal(receiver.settled, [[{ paymentId: "a", amount: 40000 }, { paymentId: "b", amount: 30000 }]]);
});

Deno.test("a Checkout payment that does not match the saved session or total is refused", async () => {
  const rows = [
    { id: "a", amount: 40000, gateway_txn_id: "cs_order" },
    { id: "b", amount: 30000, gateway_txn_id: "cs_other" },
  ];
  const foreign = checkoutWebhook(rows, "cs_order");
  equal((await foreign.handler(webhookRequest("valid"))).status, 409);
  const short = checkoutWebhook([rows[0], { ...rows[1], gateway_txn_id: "cs_order" }], "cs_order", 69999);
  equal((await short.handler(webhookRequest("valid"))).status, 409);
  const missing = checkoutWebhook(rows, null);
  equal((await missing.handler(webhookRequest("valid"))).status, 409);
  equal(foreign.calls.length + short.calls.length + missing.calls.length, 0);
});

for (const role of ["ADMIN", "CLUB", "COACH"]) {
  Deno.test("no full confirmation on installments for " + role, async () => {
    const services = database("CAMP", role);
    for (const date of [null, "2026-01-01"]) {
      Object.assign(services.payment, { deposit_amount: 2500, deposit_paid_at: date });
      equal((await cashPaymentHandler(services)(cashRequest())).status, 409);
    }
    equal(services.calls, []);
  });
}

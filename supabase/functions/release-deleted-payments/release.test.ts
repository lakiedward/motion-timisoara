import type { SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2";
import { releaseDeletedPayments } from "./release.ts";

function equal(actual: unknown, expected: unknown) {
  if (JSON.stringify(actual) !== JSON.stringify(expected)) {
    throw new Error(`Expected ${JSON.stringify(expected)}, received ${JSON.stringify(actual)}`);
  }
}

const payment = (id: string, gateway: string, amount = 5000) =>
  ({ id, amount, currency: "RON", gateway_txn_id: gateway });

function database(rows: unknown, error: unknown = null, settled: { gateway_txn_id: string; amount: number }[] = []) {
  const calls: [string, unknown][] = [];
  const query = {
    select: () => query,
    eq: (_column: string, gateway: string) =>
      Promise.resolve({
        data: [...rows as typeof settled, ...settled].filter((row) => row.gateway_txn_id === gateway),
        error: null,
      }),
    not: () => query,
    in: () => query,
    order: () => query,
    limit: () => Promise.resolve({ data: rows, error }),
  };
  const db = {
    from: () => query,
    rpc(name: string, args: Record<string, unknown>) {
      calls.push([name, args.p_payment_id ? `${args.p_payment_id}:${args.p_result}:${args.p_amount}` : args.p_gateway_id]);
      return Promise.resolve({
        data: name === "finish_payment_release" ? 1 : { changed: false, status: "SUCCEEDED", sessionsAdded: 0 },
        error: null,
      });
    },
  };
  return { db: db as unknown as SupabaseClient, calls };
}

function stripe(objects: Record<string, Record<string, unknown> | Error>) {
  const actions: string[] = [];
  const read = (id: string) => {
    const found = objects[id];
    return found instanceof Error ? Promise.reject(found) : Promise.resolve(found);
  };
  const api = {
    checkout: {
      sessions: {
        retrieve: read,
        expire(id: string) {
          actions.push(`expire ${id}`);
          return Promise.resolve({ ...objects[id], status: "expired" });
        },
      },
    },
    paymentIntents: {
      retrieve: read,
      cancel(id: string) {
        actions.push(`cancel ${id}`);
        return Promise.resolve({ ...objects[id], status: "canceled" });
      },
    },
  };
  return { api: api as unknown as Parameters<typeof releaseDeletedPayments>[1], actions };
}

Deno.test("open checkout and intent are closed in Stripe, then in the database", async () => {
  const { db, calls } = database([payment("a", "cs_open"), payment("b", "cs_open"), payment("c", "pi_open")]);
  const { api, actions } = stripe({ cs_open: { status: "open" }, pi_open: { status: "requires_payment_method" } });
  equal(await releaseDeletedPayments(db, api), { closed: 3, paid: 0, waiting: 0, failed: 0 });
  equal(actions, ["expire cs_open", "cancel pi_open"]);
  equal(calls, [["finish_payment_release", "cs_open"], ["finish_payment_release", "pi_open"]]);
});

Deno.test("already closed or unknown payments are not closed again in Stripe", async () => {
  const missing = Object.assign(new Error("missing"), { code: "resource_missing" });
  const { db, calls } = database([payment("a", "cs_old"), payment("b", "pi_old"), payment("c", "cs_missing")]);
  const { api, actions } = stripe({ cs_old: { status: "expired" }, pi_old: { status: "canceled" }, cs_missing: missing });
  equal(await releaseDeletedPayments(db, api), { closed: 3, paid: 0, waiting: 0, failed: 0 });
  equal(actions, []);
  equal(calls.length, 3);
});

Deno.test("a collected payment is recorded for every line", async () => {
  const { db, calls } = database([payment("a", "cs_paid", 3000), payment("b", "cs_paid", 2000), payment("c", "pi_paid")]);
  const { api, actions } = stripe({
    cs_paid: { status: "complete", payment_status: "paid", amount_total: 5000 },
    pi_paid: { status: "succeeded", amount_received: 5000 },
  });
  equal(await releaseDeletedPayments(db, api), { closed: 0, paid: 3, waiting: 0, failed: 0 });
  equal(actions, []);
  equal(calls.map(([, value]) => value), ["a:SUCCEEDED:3000", "b:SUCCEEDED:2000", "c:SUCCEEDED:5000"]);
});

Deno.test("lines already recorded count toward the collected total", async () => {
  const { db, calls } = database([payment("b", "cs_paid", 2000)], null, [payment("a", "cs_paid", 3000)]);
  const { api } = stripe({ cs_paid: { status: "complete", payment_status: "paid", amount_total: 5000 } });
  equal(await releaseDeletedPayments(db, api), { closed: 0, paid: 1, waiting: 0, failed: 0 });
  equal(calls.map(([, value]) => value), ["b:SUCCEEDED:2000"]);
});

Deno.test("processing payments wait and one Stripe failure does not stop the rest", async () => {
  const { db, calls } = database([
    payment("a", "pi_processing"), payment("b", "cs_down"), payment("c", "cs_wrong"), payment("d", "cs_open"),
  ]);
  const { api } = stripe({
    pi_processing: { status: "processing" },
    cs_down: new Error("offline"),
    cs_wrong: { status: "complete", payment_status: "paid", amount_total: 1 },
    cs_open: { status: "open" },
  });
  equal(await releaseDeletedPayments(db, api), { closed: 1, paid: 0, waiting: 1, failed: 2 });
  equal(calls, [["finish_payment_release", "cs_open"]]);
});

Deno.test("an unreadable payment list stops the run", async () => {
  const { api } = stripe({});
  let refused = false;
  await releaseDeletedPayments(database(null, { message: "offline" }).db, api).catch(() => refused = true);
  equal(refused, true);
});

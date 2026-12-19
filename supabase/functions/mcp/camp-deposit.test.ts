import { assert, assertEquals, assertThrows } from "https://deno.land/std@0.177.0/testing/asserts.ts";
import type { ToolContext } from "./context.ts";
import { runTool } from "./lib/define.ts";
import { ToolError } from "./lib/errors.ts";
import { campPaymentFields } from "./tools/camps.ts";
import { allTools } from "./tools/index.ts";

const paymentId = "11111111-1111-4111-8111-111111111111";
const confirm = allTools.find((tool) => tool.name === "confirm_camp_installment")!;
const save = allTools.find((tool) => tool.name === "save_camp")!;

Deno.test("camp: fixed and percent imply cash, free children exempt, half rounds up", () => {
  assertEquals(campPaymentFields({}, [0]), { allow_cash: false, deposit_mode: "OFF", deposit_value: 0 });
  assertEquals(campPaymentFields({ depositMode: "FIXED", depositValue: 200 }, [0, 300, 400]),
    { allow_cash: true, deposit_mode: "FIXED", deposit_value: 200 });
  assertEquals(campPaymentFields({ depositMode: "PERCENT", depositValue: 25, allowCash: false }, [2, 0, 4]),
    { allow_cash: true, deposit_mode: "PERCENT", deposit_value: 25 });
  assertEquals(campPaymentFields({}, [300], { allow_cash: true, deposit_mode: "OFF" }), { allow_cash: true });
  assertEquals(campPaymentFields({ depositMode: "OFF", depositValue: 0 }, [0],
    { allow_cash: true, deposit_mode: "FIXED", deposit_value: 100 }),
    { allow_cash: true, deposit_mode: "OFF", deposit_value: 0 });
});

Deno.test("camp: reject incomplete terms, all free, invalid child or adult and rounded extremes", () => {
  const fixed = { depositMode: "FIXED" as const, depositValue: 100 };
  for (const rates of [[0, 0], [100, 300], [300, 99]]) {
    assertThrows(() => campPaymentFields(fixed, rates), ToolError);
  }
  for (const depositValue of [0, 1, 99, 100, 1.5]) {
    assertThrows(() => campPaymentFields({ depositMode: "PERCENT", depositValue }, [2]), ToolError);
  }
  assertThrows(() => campPaymentFields({ depositMode: "FIXED" }, [300]), ToolError);
  assertThrows(() => campPaymentFields({ depositValue: 10 }, [300]), ToolError);
  assertThrows(() => campPaymentFields({ depositMode: "OFF", depositValue: 1 }, [300]), ToolError);
});

function fixture(role: "COACH" | "CLUB", denied = false) {
  const calls: { name: string; args: Record<string, unknown> }[] = [];
  const logs: { ok: boolean }[] = [];
  const camp = {
    slug: "camp", allow_cash: true, deposit_mode: "FIXED", deposit_value: 100,
    rules: "Regulament existent", rules_file_storage_path: "camp/test.pdf", rules_file_name: "test.pdf",
  };
  const query = {
    select: () => query, eq: () => query, gte: () => ({ count: 0 }),
    maybeSingle: () => ({ data: camp }), insert: (entry: { ok: boolean }) => { logs.push(entry); return {}; },
  };
  const ctx = {
    role, userId: paymentId, clubId: role === "CLUB" ? paymentId : null, clientId: "test", now: () => new Date(),
    db: {
      from: () => query,
      rpc: (name: string, args: Record<string, unknown>) => {
        calls.push({ name, args });
        return { error: denied ? { code: "42501" } : null };
      },
    },
  } as unknown as ToolContext;
  return { ctx, calls, logs };
}

Deno.test("save_camp: revalidate stored deposit, preserve cash and omit unchanged pair, replace explicitly", async () => {
  const { ctx, calls } = fixture("CLUB");
  const item = (amount: number) => ({ name: "Transport", amount });
  const args = save.input.parse({
    id: paymentId, title: "Tabără", periodStart: "2027-01-01", periodEnd: "2027-01-02",
    agePrices: [{ ageFrom: 5, ageTo: 10, components: [item(0)] }], adultPrice: [item(60), item(60)],
  });
  assert((await runTool(save, { ...args, adultPrice: [item(100)] }, ctx)).isError);
  assertEquals(calls.length, 0);
  assert(!(await runTool(save, args, ctx)).isError);
  assertEquals(calls[0].name, "save_camp_offer");
  const fields = calls[0].args.p_metadata as Record<string, unknown>;
  assertEquals(fields.allow_cash, true);
  assert(!("deposit_mode" in fields || "deposit_value" in fields));
  assert(!(await runTool(save, { ...args, depositMode: "PERCENT", depositValue: 50 }, ctx)).isError);
  assertEquals(calls[1].args.p_metadata, { ...fields, deposit_mode: "PERCENT", deposit_value: 50 });
});

for (const role of ["COACH", "CLUB"] as const) {
  Deno.test(`save_camp: ${role} title edit preserves rules, file, cash and deposit together`, async () => {
    const { ctx, calls } = fixture(role);
    const price = [{ name: "Transport", amount: 500 }];
    const args = save.input.parse({
      id: paymentId, title: "Alt titlu", periodStart: "2027-01-01", periodEnd: "2027-01-02",
      agePrices: [{ ageFrom: 5, ageTo: 10, components: price }], adultPrice: price,
    });
    assert(!(await runTool(save, args, ctx)).isError);
    assertEquals(calls.map((call) => call.name), ["save_camp_offer"]);
    const meta = calls[0].args.p_metadata as Record<string, unknown>;
    assertEquals(meta.title, "Alt titlu");
    assertEquals(meta.allow_cash, true);
    assert(!Object.keys(meta).some((key) => key.startsWith("rules") || key.startsWith("deposit_")));
  });
}

Deno.test("cash list keeps a paid deposit pending with the exact outstanding balance", async () => {
  const tool = allTools.find((entry) => entry.name === "list_cash_payments")!;
  const row = {
    payment_id: paymentId, status: "PENDING", amount: 12000, deposit_amount: 3000,
    deposit_paid_at: "2026-12-17T10:00:00Z", collected_amount: 3000, balance_amount: 9000,
  };
  const { ctx } = fixture("COACH");
  const db = { rpc: (name: string) => {
    assertEquals(name, "get_cash_payments");
    return { data: [row, { status: "SUCCEEDED" }] };
  } } as unknown as ToolContext["db"];
  const response = await runTool(tool, tool.input.parse({}), { ...ctx, db });
  assertEquals(JSON.parse(response.content[0].text), { payments: [row] });
});

Deno.test("installments: one explicit part per caller RPC, no automatic balance", async () => {
  assertEquals(confirm.kind, "destructive");
  assertEquals(confirm.roles, ["COACH", "CLUB"]);
  assert(!confirm.input.safeParse({ paymentId }).success);
  assert(!confirm.input.safeParse({ paymentId, part: "ALL" }).success);
  for (const role of ["COACH", "CLUB"] as const) {
    for (const part of ["DEPOSIT", "BALANCE"]) {
      const { ctx, calls, logs } = fixture(role);
      assert(!(await runTool(confirm, confirm.input.parse({ paymentId, part }), ctx)).isError);
      assertEquals(calls, [{ name: "confirm_camp_installment", args: { p_payment_id: paymentId, p_part: part } }]);
      assertEquals(logs.map((entry) => entry.ok), [true]);
    }
  }
});

Deno.test("installments: pending club and delegated non-owner stopped, server denial never falls back", async () => {
  const args = { paymentId, part: "DEPOSIT" };
  const { ctx, calls, logs } = fixture("COACH", true);
  assert((await runTool(confirm, { ...args, as: "club" }, ctx)).isError);
  assert((await runTool(confirm, args, { ...ctx, role: "CLUB", clubPending: true })).isError);
  assertEquals(calls.length, 0);
  assert((await runTool(confirm, args, ctx)).isError);
  assertEquals(calls.length, 1);
  assertEquals(logs.map((entry) => entry.ok), [false, false, false]);
});

type Row = Record<string, unknown>;

function cancellationFixture(role: "COACH" | "CLUB", tables: Record<string, Row[]>, cancellations: Row[] = []) {
  const { ctx } = fixture(role);
  const calls: { name: string; args?: Row }[] = [];
  const from = (table: string) => {
    let rows = tables[table] ?? [];
    const query = {
      select: () => query,
      insert: () => ({}),
      gte: () => ({ count: 0 }),
      eq: (column: string, value: unknown) => (rows = rows.filter((row) => row[column] === value), query),
      is: (column: string, value: unknown) => (rows = rows.filter((row) => row[column] === value), query),
      maybeSingle: () => ({ data: rows[0] ?? null, error: null }),
      then: (done: (result: { data: Row[]; error: null }) => unknown) => done({ data: rows, error: null }),
    };
    return query;
  };
  const db = {
    from,
    rpc: (name: string, args?: Row) => {
      calls.push(args ? { name, args } : { name });
      return { data: name === "get_camp_cancellations" ? cancellations : { changed: true }, error: null };
    },
  } as unknown as ToolContext["db"];
  return { ctx: { ...ctx, db } as ToolContext, calls };
}

const otherId = "22222222-2222-4222-8222-222222222222";
const clubCampId = "33333333-3333-4333-8333-333333333333";
const camps = [
  { id: paymentId, coach_id: paymentId, club_id: null },
  { id: clubCampId, coach_id: paymentId, club_id: paymentId },
  { id: otherId, coach_id: otherId, club_id: null },
];
const ownCamp = { COACH: paymentId, CLUB: clubCampId } as const;
const cancelTool = allTools.find((entry) => entry.name === "cancel_camp_enrollment")!;
const listTool = allTools.find((entry) => entry.name === "list_camp_cancellations")!;

for (const role of ["COACH", "CLUB"] as const) {
  Deno.test(`cancellations: ${role} cancels only at camps they organize`, async () => {
    assertEquals(cancelTool.kind, "destructive");
    assert(!cancelTool.input.safeParse({ enrollmentId: paymentId }).success);
    assert(!cancelTool.input.safeParse({ enrollmentId: paymentId, reason: "ab" }).success);
    const args = cancelTool.input.parse({ enrollmentId: paymentId, reason: " Grup mic " });
    const attempt = async (campId: string) => {
      const { ctx, calls } = cancellationFixture(role, {
        camps,
        enrollments: [{ id: paymentId, kind: "CAMP", entity_id: campId }],
      });
      return { response: await runTool(cancelTool, args, ctx), calls };
    };
    const own = await attempt(ownCamp[role]);
    assert(!own.response.isError);
    assertEquals(own.calls, [
      { name: "cancel_camp_enrollment", args: { p_enrollment_id: paymentId, p_reason: "Grup mic" } },
    ]);
    for (const { id } of camps.filter((camp) => camp.id !== ownCamp[role])) {
      const foreign = await attempt(id);
      assert(foreign.response.isError);
      assertEquals(foreign.calls, []);
    }
    const unseen = cancellationFixture(role, { camps });
    assert((await runTool(cancelTool, args, unseen.ctx)).isError);
    assertEquals(unseen.calls, []);
  });

  Deno.test(`cancellations: ${role} lists only organized camps and no participant text`, async () => {
    const row = (camp_id: string, cancelled_by: string) => ({
      camp_id, cancelled_by, owed_amount: 3000, reason: "Motiv", history: [{ reason: "Motiv" }], deposit_terms: { refund: "x" },
    });
    const rows = [...camps.map((camp) => row(camp.id, "PARTICIPANT")), row(ownCamp[role], "ORGANIZER")];
    const expected = [
      { camp_id: ownCamp[role], cancelled_by: "PARTICIPANT", owed_amount: 3000 },
      { camp_id: ownCamp[role], cancelled_by: "ORGANIZER", owed_amount: 3000, reason: "Motiv" },
    ];
    const list = async (input: object) => {
      const { ctx } = cancellationFixture(role, { camps }, rows);
      return JSON.parse((await runTool(listTool, listTool.input.parse(input), ctx)).content[0].text).cancellations;
    };
    assertEquals(await list({}), expected);
    assertEquals(await list({ campId: ownCamp[role] }), expected);
    assertEquals(await list({ campId: otherId }), []);
  });
}

Deno.test("cancellations: a refund confirmation calls one RPC and a server denial is an error", async () => {
  const refund = allTools.find((entry) => entry.name === "confirm_camp_refund")!;
  assertEquals(refund.kind, "destructive");
  const args = refund.input.parse({ refundId: paymentId });
  const { ctx, calls } = fixture("COACH");
  assert(!(await runTool(refund, args, ctx)).isError);
  assertEquals(calls, [{ name: "confirm_camp_refund", args: { p_refund_id: paymentId } }]);
  assert((await runTool(refund, args, fixture("CLUB", true).ctx)).isError);
});

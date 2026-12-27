import { assert, assertEquals, assertThrows } from "https://deno.land/std@0.177.0/testing/asserts.ts";
import type { ToolContext } from "./context.ts";
import { runTool } from "./lib/define.ts";
import { ToolError } from "./lib/errors.ts";
import { CAMP_DEPOSIT_LAUNCHED } from "../_shared/camp-deposit-launch.ts";
import { campPaymentFields, DEPOSIT_NOT_LAUNCHED } from "./tools/camps.ts";
import { allTools } from "./tools/index.ts";

const paymentId = "11111111-1111-4111-8111-111111111111";
const confirm = allTools.find((tool) => tool.name === "confirm_camp_installment")!;
const save = allTools.find((tool) => tool.name === "save_camp")!;

type Terms = Parameters<typeof campPaymentFields>;
const launched = (args: Terms[0], rates: Terms[1], current?: Terms[2]) => campPaymentFields(args, rates, current, true);

Deno.test("camp: fixed and percent imply cash, free children exempt, half rounds up", () => {
  assertEquals(launched({}, [0]), { allow_cash: false, deposit_mode: "OFF", deposit_value: 0 });
  assertEquals(launched({ depositMode: "FIXED", depositValue: 200 }, [0, 300, 400]),
    { allow_cash: true, deposit_mode: "FIXED", deposit_value: 200 });
  assertEquals(launched({ depositMode: "PERCENT", depositValue: 25, allowCash: false }, [2, 0, 4]),
    { allow_cash: true, deposit_mode: "PERCENT", deposit_value: 25 });
  assertEquals(launched({}, [300], { allow_cash: true, deposit_mode: "OFF" }), { allow_cash: true });
  assertEquals(launched({ depositMode: "OFF", depositValue: 0 }, [0],
    { allow_cash: true, deposit_mode: "FIXED", deposit_value: 100 }),
    { allow_cash: true, deposit_mode: "OFF", deposit_value: 0 });
});

Deno.test("camp: reject incomplete terms, all free, invalid child or adult and rounded extremes", () => {
  const fixed = { depositMode: "FIXED" as const, depositValue: 100 };
  for (const rates of [[0, 0], [100, 300], [300, 99]]) {
    assertThrows(() => launched(fixed, rates), ToolError);
  }
  for (const depositValue of [0, 1, 99, 100, 1.5]) {
    assertThrows(() => launched({ depositMode: "PERCENT", depositValue }, [2]), ToolError);
  }
  assertThrows(() => launched({ depositMode: "FIXED" }, [300]), ToolError);
  assertThrows(() => launched({ depositValue: 10 }, [300]), ToolError);
  assertThrows(() => launched({ depositMode: "OFF", depositValue: 1 }, [300]), ToolError);
});

Deno.test("before the launch any deposit is refused, OFF and an omitted one still save", () => {
  for (const current of [undefined, { allow_cash: false }]) {
    for (const args of [
      { depositMode: "PERCENT" as const, depositValue: 30 }, { depositMode: "FIXED" as const, depositValue: 100 },
      { depositMode: "FIXED" as const }, { depositValue: 10 },
    ]) assertThrows(() => campPaymentFields(args, [10000], current, false), ToolError, DEPOSIT_NOT_LAUNCHED);
    assertEquals(campPaymentFields({}, [10000], current, false).allow_cash, false);
    assertEquals(campPaymentFields({ depositMode: "OFF", depositValue: 0 }, [10000], current, false),
      { allow_cash: false, deposit_mode: "OFF", deposit_value: 0 });
  }
});

function fixture(role: "COACH" | "CLUB", denied = false) {
  const calls: { name: string; args: Record<string, unknown> }[] = [];
  const logs: { ok: boolean }[] = [];
  const camp = {
    slug: "camp", currency: "RON", allow_cash: true, deposit_mode: "FIXED", deposit_value: 100,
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
  const explicit = await runTool(save, { ...args, depositMode: "PERCENT", depositValue: 50 }, ctx);
  if (CAMP_DEPOSIT_LAUNCHED) {
    assertEquals(calls[1].args.p_metadata, { ...fields, deposit_mode: "PERCENT", deposit_value: 50 });
  } else {
    assertEquals(JSON.parse(explicit.content[0].text), { error: DEPOSIT_NOT_LAUNCHED, code: "NOT_LAUNCHED" });
    assertEquals(calls.length, 1);
  }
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

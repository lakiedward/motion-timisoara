import { assertEquals } from "https://deno.land/std@0.177.0/testing/asserts.ts";
import type { ToolContext } from "./context.ts";
import { runTool } from "./lib/define.ts";
import { allTools } from "./tools/index.ts";

const id = "11111111-1111-4111-8111-111111111111";
const SAVED = 5_000_000;
const BNR = 5_200_000;
const tool = (name: string) => allTools.find((each) => each.name === name)!;

function fixture(role: "COACH" | "CLUB", open: number, failed = false, row: Record<string, unknown> = {}) {
  const camp = { id, slug: "tabara", currency: "EUR", eur_ron_rate_micros: SAVED, ...row };
  const saves: Record<string, unknown>[] = [];
  const checks: unknown[] = [];
  const table = (name: string) => {
    const filters: unknown[] = [];
    const query: Record<string, unknown> = {
      eq: (column: string, value: unknown) => {
        filters.push([column, value]);
        return query;
      },
      gte: () => ({ count: 0 }),
      insert: () => ({}),
      order: () => ({ data: [] }),
      maybeSingle: () => ({ data: name === "camps" ? camp : null }),
      in: (column: string, values: unknown) => {
        checks.push([name, ...filters, [column, values]]);
        return failed ? { count: null, error: { message: "unavailable" } } : { count: open, error: null };
      },
    };
    query.select = () => query;
    return query;
  };
  const ctx = {
    role, userId: id, clubId: role === "CLUB" ? id : null, clientId: "test", siteUrl: "http://localhost",
    now: () => new Date("2026-12-19T10:00:00Z"),
    invoke: () => Promise.resolve({ eur_ron_millionths: BNR }),
    db: {
      from: table,
      rpc: (_: string, args: Record<string, unknown>) => {
        saves.push(args);
        return { error: null };
      },
    },
  } as unknown as ToolContext;
  const call = async (name: string, args: Record<string, unknown>) => {
    const result = await runTool(tool(name), tool(name).input.parse(args), ctx);
    return JSON.parse(result.content[0].text) as Record<string, unknown>;
  };
  const save = async (args: Record<string, unknown>, amount = 10_000) => {
    const price = [{ name: "Participare", amount }];
    const result = await call("save_camp", {
      id, title: "Tabără", periodStart: "2028-07-01", periodEnd: "2028-07-05",
      agePrices: [{ ageFrom: 5, ageTo: 10, components: price }], adultPrice: price, ...args,
    });
    const last = saves.at(-1);
    return result.code ?? [last?.p_currency, last?.p_eur_ron_rate_micros, (last?.p_adult_price as { amount: number }).amount];
  };
  return { call, save, saves, checks };
}

for (const role of ["COACH", "CLUB"] as const) {
  Deno.test(`save_camp: ${role} with enrollments keeps currency and rate, price stays editable`, async () => {
    const { save, checks } = fixture(role, 1);
    assertEquals(await save({ currency: "EUR" }, 20_000), ["EUR", SAVED, 20_000]);
    assertEquals(await save({ currency: "EUR", eurRonRateMicros: null }, 30_000), ["EUR", SAVED, 30_000]);
    assertEquals(await save({ currency: "EUR", eurRonRateMicros: SAVED }, 40_000), ["EUR", SAVED, 40_000]);
    assertEquals(checks.at(-1), ["enrollments", ["kind", "CAMP"], ["entity_id", id], ["status", ["ACTIVE", "PENDING"]]]);
    assertEquals(await fixture(role, 1, false, { currency: "RON", eur_ron_rate_micros: null }).save({ currency: "RON" }, 20_000), ["RON", null, 20_000]);
  });

  Deno.test(`save_camp: ${role} with enrollments refuses another currency or rate`, async () => {
    const eur = fixture(role, 1);
    assertEquals(await eur.save({ currency: "EUR", eurRonRateMicros: 5_100_000 }), "LOCKED");
    assertEquals(await eur.save({ currency: "RON" }), "LOCKED");
    const ron = fixture(role, 1, false, { currency: "RON", eur_ron_rate_micros: null });
    assertEquals(await ron.save({ currency: "EUR" }), "LOCKED");
    assertEquals([eur.saves, ron.saves], [[], []]);
  });

  Deno.test(`save_camp: ${role} without enrollments can change currency and rate`, async () => {
    const { save } = fixture(role, 0);
    assertEquals(await save({ currency: "EUR" }), ["EUR", SAVED, 10_000]);
    assertEquals(await save({}), ["EUR", SAVED, 10_000]);
    assertEquals(await save({ currency: "EUR", eurRonRateMicros: null }), ["EUR", BNR, 10_000]);
    assertEquals(await save({ currency: "EUR", eurRonRateMicros: 5_100_000 }), ["EUR", 5_100_000, 10_000]);
    assertEquals(await save({ currency: "RON" }), ["RON", null, 10_000]);
  });

  Deno.test(`save_camp: ${role} a failed enrollment check saves nothing with other terms`, async () => {
    const { save, saves } = fixture(role, 0, true);
    for (const args of [{ currency: "EUR", eurRonRateMicros: null }, { currency: "EUR", eurRonRateMicros: 5_100_000 }, { currency: "RON" }]) {
      assertEquals(typeof await save(args), "string");
    }
    assertEquals(saves, []);
  });

  Deno.test(`get_camp: ${role} sees whether the camp has enrollments`, async () => {
    assertEquals((await fixture(role, 2).call("get_camp", { id })).hasActiveEnrollments, true);
    assertEquals((await fixture(role, 0).call("get_camp", { id })).hasActiveEnrollments, false);
  });
}

import { assert, assertEquals } from "https://deno.land/std@0.177.0/testing/asserts.ts";
import type { ToolContext } from "./context.ts";
import { runTool } from "./lib/define.ts";
import { DEPOSIT_NOT_LAUNCHED } from "./tools/camps.ts";
import { allTools } from "./tools/index.ts";

const id = "11111111-1111-4111-8111-111111111111";
const other = "22222222-2222-4222-8222-222222222222";
const tool = (name: string) => allTools.find((each) => each.name === name)!;
const stored = {
  id, slug: "tabara", title: "Tabără", name: "Ofertă", description: "Descriere", rules: "Reguli", location_id: id,
  location_text: "Straja", capacity: 20, allow_cash: true, currency: "EUR", eur_ron_rate_micros: 5_000_000,
  start_time: "09:00", end_time: "10:00", age_from: 5, age_to: 10,
  recurrence_rule: JSON.stringify({ daySchedules: { "1": { start: "09:00", end: "10:00" } } }),
};

function fixture(role: "COACH" | "CLUB", row: Record<string, unknown> = stored) {
  const writes: Record<string, unknown>[] = [];
  let rates = 0;
  const query = {
    select: () => query, eq: () => query, neq: () => query, in: () => query, gte: () => ({ count: 0 }),
    gt: () => ({ data: [] }), limit: () => ({ data: [] }), insert: () => ({}),
    maybeSingle: () => ({ data: row }), single: () => ({ data: row }),
    update: (values: Record<string, unknown>) => {
      writes.push(values);
      return query;
    },
  };
  const ctx = {
    role, userId: id, clubId: role === "CLUB" ? id : null, clientId: "test", now: () => new Date("2026-12-19T10:00:00Z"),
    invoke: () => {
      rates++;
      return Promise.resolve({ eur_ron_millionths: 5_100_000 });
    },
    db: {
      from: () => query,
      rpc: (_: string, args: Record<string, unknown>) => {
        writes.push(args);
        return { error: null };
      },
    },
  } as unknown as ToolContext;
  const save = async (name: string, args: Record<string, unknown>) =>
    await runTool(tool(name), tool(name).input.parse(args), ctx);
  return { save, writes, rates: () => rates };
}

const price = [{ name: "Participare", amount: 10_000 }];
const camp = {
  id, title: "Titlu nou", periodStart: "2028-07-01", periodEnd: "2028-07-05",
  agePrices: [{ ageFrom: 5, ageTo: 10, components: price }], adultPrice: price,
};
const kept = {
  description: "Descriere", location_id: id, location_text: "Straja", capacity: 20, allow_cash: true,
};

for (const role of ["COACH", "CLUB"] as const) {
  const edit = async (extra: Record<string, unknown>, row?: Record<string, unknown>) => {
    const { save, writes, rates } = fixture(role, row);
    const result = await save("save_camp", { ...camp, ...extra });
    assert(!result.isError, result.content[0].text);
    const meta = writes[0].p_metadata as Record<string, unknown>;
    const { title: _title, slug: _slug, period_start: _start, period_end: _end, ...details } = meta;
    return { details, currency: writes[0].p_currency, rate: writes[0].p_eur_ron_rate_micros, rates: rates() };
  };

  Deno.test(`save_camp: ${role} edit keeps every omitted field, currency and rate`, async () => {
    assertEquals(await edit({}), { details: kept, currency: "EUR", rate: 5_000_000, rates: 0 });
    assertEquals((await edit({}, { ...stored, allow_cash: false })).details.allow_cash, false);
    assertEquals((await edit({ currency: "EUR" })).rate, 5_000_000);
    assertEquals((await edit({ eurRonRateMicros: null })).rate, 5_100_000);
    assertEquals(await edit({ currency: "RON" }), { details: kept, currency: "RON", rate: null, rates: 0 });
  });

  Deno.test(`save_camp: ${role} explicit values and clears still apply`, async () => {
    const cleared = { description: null, rules: null, locationId: null, locationText: null, capacity: null, allowCash: false };
    const empty = { description: null, rules: null, location_id: null, location_text: null, capacity: null, allow_cash: false };
    assertEquals((await edit(cleared)).details, empty);
    assertEquals((await edit({ ...cleared, description: " ", rules: "", locationText: " " })).details, empty);
    assertEquals((await edit({ rules: "Altele", capacity: 8 })).details, { ...kept, rules: "Altele", capacity: 8 });
    assertEquals((await edit({ campRequirements: [] })).details, { ...kept, camp_requirements: [] });
  });

  Deno.test(`save_camp: ${role} a new place never keeps half of the old one`, async () => {
    const place = async (extra: Record<string, unknown>) => {
      const { details } = await edit(extra);
      return [details.location_id, details.location_text];
    };
    assertEquals(await place({ locationId: id }), [id, "Straja"]);
    assertEquals(await place({ locationText: "Straja" }), [id, "Straja"]);
    assertEquals(await place({ locationId: other }), [other, null]);
    assertEquals(await place({ locationText: "Parâng" }), [null, "Parâng"]);
    assertEquals(await place({ locationId: other, locationText: "Parâng" }), [other, "Parâng"]);
    assertEquals(await place({ locationId: null, locationText: "Straja" }), [null, "Straja"]);
  });

  Deno.test(`save_camp: ${role} a deposit is refused before any write, OFF is accepted`, async () => {
    for (
      const deposit of [
        { depositMode: "PERCENT", depositValue: 30 }, { depositMode: "FIXED", depositValue: 100 },
        { depositMode: "FIXED" }, { depositValue: 10 },
      ]
    ) {
      for (const target of [{}, { id: undefined, heroImageUrl: "https://example.com/a.jpg" }]) {
        const { save, writes } = fixture(role);
        const result = await save("save_camp", { ...camp, ...target, ...deposit });
        assertEquals(JSON.parse(result.content[0].text), { error: DEPOSIT_NOT_LAUNCHED, code: "NOT_LAUNCHED" });
        assertEquals(writes, []);
      }
    }
    assertEquals((await edit({ depositMode: "OFF", depositValue: 0 })).details, kept);
  });

  Deno.test(`update_course and update_activity: ${role} write only the given field`, async () => {
    for (const name of ["update_course", "update_activity"]) {
      const { save, writes, rates } = fixture(role);
      assert(!(await save(name, { id, name: "Nume nou" })).isError);
      assertEquals(writes, [{ name: "Nume nou" }]);
      assertEquals(rates(), 0);
    }
  });
}

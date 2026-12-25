import { assert, assertEquals } from "https://deno.land/std@0.177.0/testing/asserts.ts";
import type { ToolContext } from "./context.ts";
import { runTool } from "./lib/define.ts";
import { allTools } from "./tools/index.ts";

const offerId = "11111111-1111-4111-8111-111111111111";
const tool = (name: string) => allTools.find((each) => each.name === name)!;
const refusal = "Sunt deja 12 înscriși, cu tot cu plățile în așteptare. Numărul total de locuri nu poate fi mai mic de 12.";
const tooLow = { code: "23514", message: refusal, details: '{"enrolled": 12}', hint: "capacity_below_enrolled" };

function fixture(role: "COACH" | "CLUB", error: unknown = null) {
  const calls: { name: string; args: unknown }[] = [];
  const row = { id: offerId, slug: "oferta", capacity: 20, currency: "RON", recurrence_rule: null };
  const query = {
    select: () => query, eq: () => query, gte: () => ({ count: 0 }), insert: () => ({}),
    maybeSingle: () => ({ data: row }),
    update: (values: unknown) => {
      calls.push({ name: "update", args: values });
      return query;
    },
    single: () => ({ data: error ? null : row, error }),
  };
  const ctx = {
    role, userId: offerId, clubId: role === "CLUB" ? offerId : null, clientId: "test", now: () => new Date(),
    db: {
      from: () => query,
      rpc: (name: string, args: unknown) => {
        calls.push({ name, args });
        return error ? { data: null, error } : { data: { enrolled: 12, freeSpots: 5, capacity: 17 }, error: null };
      },
    },
  } as unknown as ToolContext;
  return { ctx, calls };
}

Deno.test("free spots: the server adds the enrolled for every offer kind", async () => {
  const def = tool("set_offer_free_spots");
  for (const role of ["COACH", "CLUB"] as const) {
    for (const kind of ["COURSE", "ACTIVITY", "CAMP"]) {
      const { ctx, calls } = fixture(role);
      const result = await runTool(def, { kind, id: offerId, freeSpots: 5 }, ctx);
      assertEquals(JSON.parse(result.content[0].text), { id: offerId, kind, enrolled: 12, freeSpots: 5, capacity: 17 });
      assertEquals(calls, [{ name: "set_offer_free_spots", args: { p_kind: kind, p_offer_id: offerId, p_free_spots: 5 } }]);
    }
  }
  const valid = { kind: "CAMP", id: offerId, freeSpots: 0 };
  assert(def.input.safeParse(valid).success);
  for (const bad of [{ freeSpots: -1 }, { freeSpots: 1.5 }, { freeSpots: 10_001 }, { kind: "COMPETITION" }]) {
    assert(!def.input.safeParse({ ...valid, ...bad }).success);
  }
});

Deno.test("total below the enrolled: the count from the database reaches the caller", async () => {
  const component = [{ name: "Participare", amount: 100 }];
  const edits = {
    update_course: { id: offerId, capacity: 8 },
    update_activity: { id: offerId, capacity: 8 },
    save_camp: {
      id: offerId, capacity: 8, title: "Tabără", periodStart: "2028-07-01", periodEnd: "2028-07-05", currency: "RON",
      agePrices: [{ ageFrom: 5, ageTo: 10, components: component }], adultPrice: component,
    },
  };
  for (const role of ["COACH", "CLUB"] as const) {
    for (const [name, args] of Object.entries(edits)) {
      const { ctx, calls } = fixture(role, tooLow);
      const result = await runTool(tool(name), tool(name).input.parse(args), ctx);
      assert(result.isError);
      assertEquals(JSON.parse(result.content[0].text), { error: refusal, code: "CAPACITY_BELOW_ENROLLED", enrolled: 12 });
      assertEquals(calls.length, 1);
    }
  }
});

import { assert, assertEquals } from "https://deno.land/std@0.177.0/testing/asserts.ts";
import type { ToolContext } from "./context.ts";
import { runTool } from "./lib/define.ts";
import { allTools } from "./tools/index.ts";

const save = allTools.find((tool) => tool.name === "save_camp")!;
const id = "11111111-1111-4111-8111-111111111111";
const price = [{ name: "Transport", amount: 12000 }];

// Inspect the exact RPC payload. Stop creation before the separate image upload.
async function metadata(fields: Record<string, unknown>, create = false) {
  const args = save.input.parse({
    ...(create ? { heroImageUrl: "https://example.org/camp.jpg" } : { id }),
    title: "Tabără", periodStart: "2027-01-01", periodEnd: "2027-01-02",
    agePrices: [{ ageFrom: 5, ageTo: 10, components: price }], adultPrice: price,
    ...fields,
  });
  const current = {
    currency: "RON", slug: "camp", rules: "Regulament existent", rules_file_storage_path: "camp/test.pdf",
    rules_file_name: "test.pdf", allow_cash: true, deposit_mode: "FIXED", deposit_value: 3000,
  };
  const query = {
    select: () => query, eq: () => query, neq: () => query, limit: () => ({ data: [] }),
    gte: () => ({ count: 0 }), insert: () => ({}), maybeSingle: () => ({ data: current }),
  };
  const calls: string[] = [];
  let payload: Record<string, unknown> | undefined;
  const ctx = {
    role: "COACH", userId: id, clientId: "test", now: () => new Date(),
    db: {
      from: (table: string) => {
        calls.push(table);
        return query;
      },
      rpc: (name: string, params: { p_metadata: Record<string, unknown> }) => {
        calls.push(name);
        payload = params.p_metadata;
        return { error: create ? { code: "23514" } : null };
      },
    },
  } as unknown as ToolContext;
  const result = await runTool(save, args, ctx);
  assertEquals(Boolean(result.isError), create);
  assertEquals(calls, ["mcp_action_log", "camps", "save_camp_offer", "mcp_action_log"]);
  assert(payload);
  assert(!Object.keys(payload).some((key) => key.startsWith("rules_file")));
  return payload;
}

Deno.test("save_camp: omitted rules preserve existing text alongside a file", async () => {
  const payload = await metadata({ title: "Alt titlu" });
  assert(!Object.hasOwn(payload, "rules"));
});

Deno.test("save_camp: replace only the text alongside a file", async () => {
  assertEquals((await metadata({ rules: "  Text nou  " })).rules, "Text nou");
});

Deno.test("save_camp: explicit null or blank clears only the text", async () => {
  for (const rules of [null, "", "  \n "]) {
    assertEquals((await metadata({ rules })).rules, null);
  }
});

Deno.test("save_camp: create without text relies on the RPC default", async () => {
  assert(!Object.hasOwn(await metadata({}, true), "rules"));
});

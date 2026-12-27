import { assertEquals, assertRejects } from "https://deno.land/std@0.177.0/testing/asserts.ts";
import type { SupabaseClient } from "npm:@supabase/supabase-js@2.108.2";
import type { ToolContext } from "./context.ts";
import { ToolError } from "./lib/errors.ts";
import { applyOfferTerms } from "./tools/shared.ts";

const SAVED = 5_000_000;
const BNR = 5_200_000;
const FIELDS = ["currency", "price"];

function context(open: number, error: { message: string } | null = null): ToolContext {
  const query = { select: () => query, eq: () => query, in: () => Promise.resolve({ count: open, error }) };
  return {
    role: "COACH",
    clubId: null,
    db: { from: () => query } as unknown as SupabaseClient,
    invoke: () => Promise.resolve({ eur_ron_millionths: BNR }),
  } as unknown as ToolContext;
}

async function apply(
  ctx: ToolContext,
  next: Record<string, unknown>,
  rate?: number | null,
  current: Record<string, unknown> = { currency: "EUR", price: 1000, eur_ron_rate_micros: SAVED },
) {
  await applyOfferTerms(ctx, "COURSE", "offer", current, next, FIELDS, rate);
  return next;
}

Deno.test("an offer with enrollments keeps its saved EUR/RON rate", async () => {
  for (const next of [{}, { name: "Nou" }, { currency: "EUR" }]) {
    const error = await assertRejects(() => apply(context(1), next, 20_000_000), ToolError);
    assertEquals(error.code, "LOCKED");
  }
  assertEquals(await apply(context(1), { name: "Nou" }), { name: "Nou" });
  assertEquals(await apply(context(1), {}, SAVED), { eur_ron_rate_micros: SAVED });
  assertEquals(await apply(context(1), {}, null), { eur_ron_rate_micros: SAVED });
  assertEquals(await apply(context(1), { currency: "EUR" }), { currency: "EUR", eur_ron_rate_micros: SAVED });
});

Deno.test("an offer without enrollments can change its EUR/RON rate", async () => {
  assertEquals(await apply(context(0), {}, 5_100_000), { eur_ron_rate_micros: 5_100_000 });
  assertEquals(await apply(context(0), { currency: "EUR" }), { currency: "EUR", eur_ron_rate_micros: BNR });
  assertEquals(await apply(context(0), { currency: "RON" }), { currency: "RON", eur_ron_rate_micros: null });
});

Deno.test("a failed enrollment check refuses a new EUR/RON rate", async () => {
  await assertRejects(() => apply(context(0, { message: "unavailable" }), {}, 20_000_000), ToolError);
});

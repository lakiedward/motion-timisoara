import { assertEquals, assertRejects } from "https://deno.land/std@0.177.0/testing/asserts.ts";
import type { SupabaseClient } from "npm:@supabase/supabase-js@2.108.2";
import type { ToolContext } from "./context.ts";
import { ToolError } from "./lib/errors.ts";
import { activityTools } from "./tools/activities.ts";

const ACTIVITY = "33333333-3333-4333-8333-333333333333";
const CLUB = "22222222-2222-4222-8222-222222222222";
const update = activityTools.find((t) => t.name === "update_activity")!;

type Counts = { data: unknown; error: { code: string; message: string } | null };

function setup(owner: Partial<ToolContext>, counts: Counts, visible = 0) {
  const saved: unknown[] = [];
  const calls: unknown[] = [];
  const activities = {
    select: () => activities,
    eq: () => activities,
    maybeSingle: () => Promise.resolve({ data: { id: ACTIVITY, price: 5000, currency: "RON" }, error: null }),
    single: () => Promise.resolve({ data: { id: ACTIVITY }, error: null }),
    update: (row: unknown) => {
      saved.push(row);
      return activities;
    },
  };
  const enrollments = {
    select: () => enrollments,
    eq: () => enrollments,
    in: () => Promise.resolve({ count: visible, error: null }),
  };
  const db = {
    from: (table: string) => table === "enrollments" ? enrollments : activities,
    rpc: (name: string, args: unknown) => {
      calls.push([name, args]);
      return Promise.resolve(counts);
    },
  } as unknown as SupabaseClient;
  const ctx = { role: "CLUB", clubId: CLUB, ownedClubId: null, db, ...owner } as ToolContext;
  return { saved, calls, run: () => update.run({ id: ACTIVITY, price: 6000 } as never, ctx) };
}

const row = (active_count: number, pending_count: number, activity_id = ACTIVITY) => ({
  data: [{ activity_id, active_count, pending_count }],
  error: null,
});
const COACH_OWNER = { role: "COACH", clubId: null, ownedClubId: CLUB } as const;

Deno.test("club activity terms are locked by the club's enrollment counts", async () => {
  for (const owner of [{}, COACH_OWNER]) {
    for (const counts of [row(1, 0), row(0, 1)]) {
      const { run, saved, calls } = setup(owner, counts);
      const error = await assertRejects(run, ToolError);
      assertEquals(error.code, "LOCKED");
      assertEquals(saved, []);
      assertEquals(calls, [["club_activity_enrollment_counts", { p_club_id: CLUB }]]);
    }
  }
});

Deno.test("club activity terms stay editable without enrollments on that activity", async () => {
  for (const counts of [{ data: [], error: null }, row(3, 1, CLUB)]) {
    const { run, saved } = setup({}, counts);
    await run();
    assertEquals(saved, [{ price: 6000 }]);
  }
});

Deno.test("a failed enrollment check never counts as zero", async () => {
  for (const counts of [{ data: null, error: { code: "42501", message: "Doar clubul propriu" } }, { data: null, error: null }]) {
    const { run, saved } = setup({}, counts);
    const error = await assertRejects(run, ToolError);
    assertEquals(error.code, "ENROLLMENTS_CHECK");
    assertEquals(saved, []);
  }
});

Deno.test("a coach without a club keeps the direct enrollment check", async () => {
  const coach = { role: "COACH", clubId: null } as const;
  const locked = setup(coach, row(0, 0), 1);
  assertEquals((await assertRejects(locked.run, ToolError)).code, "LOCKED");
  const free = setup(coach, row(0, 0), 0);
  await free.run();
  assertEquals([...locked.calls, ...free.calls], []);
});

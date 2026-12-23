import { assertEquals } from "https://deno.land/std@0.177.0/testing/asserts.ts";
import { createClient } from "npm:@supabase/supabase-js@2.108.2";
import type { Role, ToolContext } from "../../functions/mcp/context.ts";
import { runTool, type ToolDef } from "../../functions/mcp/lib/define.ts";
import { activityTools } from "../../functions/mcp/tools/activities.ts";

const url = Deno.env.get("LOCAL_SUPABASE_URL") ?? "";
const key = Deno.env.get("LOCAL_ANON") ?? "";
const container = Deno.env.get("LOCAL_DB_CONTAINER") ?? "";
if (!/^http:\/\/(127\.0\.0\.1|localhost):\d+$/.test(url) || !key || !container) {
  throw new Error("Set LOCAL_SUPABASE_URL (local only), LOCAL_ANON and LOCAL_DB_CONTAINER.");
}

async function sql(text: string): Promise<string> {
  const child = new Deno.Command("docker", {
    args: ["exec", "-i", container, "psql", "-XqAt", "-U", "postgres", "-d", "postgres", "-v", "ON_ERROR_STOP=1"],
    stdin: "piped",
    stdout: "piped",
  }).spawn();
  const writer = child.stdin.getWriter();
  await writer.write(new TextEncoder().encode(text));
  await writer.close();
  const result = await child.output();
  if (!result.success) throw new Error("Local SQL failed");
  return new TextDecoder().decode(result.stdout).trim();
}

async function account(role: "COACH" | "CLUB" | "PARENT") {
  const db = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
  const { data, error } = await db.auth.signUp({
    email: `${crypto.randomUUID()}@local.test`,
    password: crypto.randomUUID(),
  });
  if (error || !data.user) throw new Error("Local sign-up failed");
  await sql(`begin; set local session_replication_role = replica;
    update public.profiles set role = '${role}', enabled = true where id = '${data.user.id}'; commit;`);
  return { db, id: data.user.id };
}

type Account = Awaited<ReturnType<typeof account>>;

function caller({ db, id }: Account, role: Role, clubId: string | null, ownedClubId: string | null): ToolContext {
  return {
    db, userId: id, role, clubId, ownedClubId, clientId: "local-test", name: "Test", email: "test@local.test",
    siteUrl: "http://localhost", now: () => new Date(), invoke: () => Promise.reject(new Error("unexpected invoke")),
  };
}

async function call(ctx: ToolContext, name: string, args: Record<string, unknown>) {
  const tool = (activityTools as unknown as ToolDef[]).find((t) => t.name === name)!;
  const result = await runTool(tool, args, ctx);
  return JSON.parse(result.content[0].text) as Record<string, unknown>;
}

async function setup() {
  const [club, owner, teacher, parent] = await Promise.all([
    account("CLUB"), account("COACH"), account("COACH"), account("PARENT"),
  ]);
  const ids = {
    club: crypto.randomUUID(), ownedClub: crypto.randomUUID(), place: crypto.randomUUID(), newPlace: crypto.randomUUID(),
    child: crypto.randomUUID(), activity: crypto.randomUUID(), ownedActivity: crypto.randomUUID(), coachProfile: crypto.randomUUID(),
  };
  await sql(`begin; set local session_replication_role = replica;
    insert into public.clubs (id, name, owner_user_id, approved_at) values
      ('${ids.club}', 'Club Test', '${club.id}', now()), ('${ids.ownedClub}', 'Club Antrenor', '${owner.id}', now());
    delete from public.coach_profiles where user_id = '${teacher.id}';
    insert into public.coach_profiles (id, user_id) values ('${ids.coachProfile}', '${teacher.id}');
    insert into public.club_coaches (club_id, coach_profile_id) values
      ('${ids.club}', '${ids.coachProfile}'), ('${ids.ownedClub}', '${ids.coachProfile}');
    insert into public.locations (id, name, type, created_by_user_id) values
      ('${ids.place}', 'Sala', 'GYM', '${club.id}'), ('${ids.newPlace}', 'Sala 2', 'GYM', '${club.id}');
    insert into public.children (id, parent_id, name, birth_date) values ('${ids.child}', '${parent.id}', 'Copil Test', '2017-01-01');
    insert into public.activities (id, name, sport_id, location_id, coach_id, club_id, activity_date, start_time, end_time, price, currency)
      select v.id, 'Activitate', (select id from public.sports limit 1), '${ids.place}', '${teacher.id}', v.club_id,
        '2030-06-01', '10:00', '11:00', 5000, 'RON'
      from (values ('${ids.activity}'::uuid, '${ids.club}'::uuid), ('${ids.ownedActivity}'::uuid, '${ids.ownedClub}'::uuid)) v(id, club_id);
    commit;`);
  const enroll = (activity: string, status: string | null) =>
    sql(`begin; set local session_replication_role = replica;
      delete from public.enrollments where entity_id = '${activity}';
      ${status ? `insert into public.enrollments (kind, entity_id, child_id, status) values ('ACTIVITY', '${activity}', '${ids.child}', '${status}');` : ""}
      commit;`);
  const saved = (activity: string) =>
    sql(`select price || '|' || currency || '|' || (location_id = '${ids.place}') from public.activities where id = '${activity}'`);
  return { ids, club, owner, teacher, enroll, saved };
}

const options = { sanitizeOps: false, sanitizeResources: false };

Deno.test("activity terms follow real enrollments for every organizer of a club activity", options, async (t) => {
  const { ids, club, owner, teacher, enroll, saved } = await setup();
  const cases: [string, ToolContext, string, Record<string, unknown>][] = [
    ["club account", caller(club, "CLUB", ids.club, null), ids.activity, {}],
    ["coach acting for the owned club", caller(owner, "COACH", null, ids.ownedClub), ids.ownedActivity, { as: "club" }],
    ["coach who owns the club", caller(owner, "COACH", null, ids.ownedClub), ids.ownedActivity, {}],
    ["coach of the activity", caller(teacher, "COACH", null, null), ids.activity, {}],
  ];
  for (const [label, ctx, activity, as] of cases) {
    await sql(`update public.activities set price = 5000 where id = '${activity}'`);
    for (const status of ["ACTIVE", "PENDING"]) {
      await t.step(`${label}: ${status} enrollment blocks the terms`, async () => {
        await enroll(activity, status);
        assertEquals((await call(ctx, "get_activity", { id: activity, ...as })).hasActiveEnrollments, true);
        for (const change of [{ price: 6000 }, { currency: "EUR", eurRonRateMicros: 5_000_000 }, { locationId: ids.newPlace }]) {
          assertEquals((await call(ctx, "update_activity", { id: activity, ...change, ...as })).code, "LOCKED");
        }
        assertEquals(await saved(activity), "5000|RON|true");
        assertEquals((await call(ctx, "update_activity", { id: activity, name: "Nume nou", ...as })).id, activity);
      });
    }
    for (const status of [null, "CANCELLED"]) {
      await t.step(`${label}: ${status ?? "no"} enrollment leaves the price editable`, async () => {
        await enroll(activity, status);
        await sql(`update public.activities set price = 5000 where id = '${activity}'`);
        assertEquals((await call(ctx, "get_activity", { id: activity, ...as })).hasActiveEnrollments, false);
        assertEquals((await call(ctx, "update_activity", { id: activity, price: 6000, ...as })).id, activity);
        assertEquals(await saved(activity), "6000|RON|true");
      });
    }
  }
  await t.step("club: the history guard still refuses deletion", async () => {
    await enroll(ids.activity, "ACTIVE");
    assertEquals((await call(cases[0][1], "delete_activity", { id: ids.activity })).code, "HAS_HISTORY");
  });
  await t.step("club: a failed check refuses the change", async () => {
    await enroll(ids.activity, null);
    const before = await saved(ids.activity);
    await sql("revoke execute on function public.club_activity_enrollment_counts(uuid) from authenticated");
    try {
      assertEquals((await call(cases[0][1], "update_activity", { id: ids.activity, price: 7000 })).code, "ENROLLMENTS_CHECK");
      assertEquals(await saved(ids.activity), before);
    } finally {
      await sql("grant execute on function public.club_activity_enrollment_counts(uuid) to authenticated");
    }
  });
});

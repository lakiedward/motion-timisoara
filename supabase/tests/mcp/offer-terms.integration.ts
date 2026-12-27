import { assertEquals } from "https://deno.land/std@0.177.0/testing/asserts.ts";
import type { ToolContext } from "../../functions/mcp/context.ts";
import { runTool, type ToolDef } from "../../functions/mcp/lib/define.ts";
import { programToRule } from "../../functions/mcp/lib/occurrences.ts";
import { activityTools } from "../../functions/mcp/tools/activities.ts";
import { courseTools } from "../../functions/mcp/tools/courses.ts";
import { account, BNR_RATE, caller, sql } from "./local.ts";

const tools = [...activityTools, ...courseTools] as unknown as ToolDef[];
const RATE = 5_000_000;

async function call(ctx: ToolContext, name: string, args: Record<string, unknown>) {
  const result = await runTool(tools.find((t) => t.name === name)!, args, ctx);
  return JSON.parse(result.content[0].text) as Record<string, unknown>;
}

const [club, owner, teacher, parent] = await Promise.all([
  account("CLUB"), account("COACH"), account("COACH"), account("PARENT"),
]);
const clubId = crypto.randomUUID(), ownedId = crypto.randomUUID(), coachProfile = crypto.randomUUID();
const place = crypto.randomUUID(), child = crypto.randomUUID();
const offers = {
  ACTIVITY: { [clubId]: crypto.randomUUID(), [ownedId]: crypto.randomUUID() },
  COURSE: { [clubId]: crypto.randomUUID(), [ownedId]: crypto.randomUUID() },
};
const RULE = programToRule([{ weekday: 1, start: "10:00", end: "11:00" }]);
await sql(`begin; set local session_replication_role = replica;
  insert into public.clubs (id, name, owner_user_id, approved_at) values
    ('${clubId}', 'Club Test', '${club.id}', now()), ('${ownedId}', 'Club Antrenor', '${owner.id}', now());
  delete from public.coach_profiles where user_id = '${teacher.id}';
  insert into public.coach_profiles (id, user_id) values ('${coachProfile}', '${teacher.id}');
  insert into public.club_coaches (club_id, coach_profile_id) values ('${clubId}', '${coachProfile}'), ('${ownedId}', '${coachProfile}');
  insert into public.locations (id, name, type, created_by_user_id) values ('${place}', 'Sala', 'GYM', '${club.id}');
  insert into public.children (id, parent_id, name, birth_date) values ('${child}', '${parent.id}', 'Copil Test', '2017-01-01');
  ${[clubId, ownedId].map((c) => `
  insert into public.activities (id, name, sport_id, location_id, coach_id, club_id, activity_date, start_time, end_time, price, currency, eur_ron_rate_micros)
    values ('${offers.ACTIVITY[c]}', 'Oferta', (select id from public.sports limit 1), '${place}', '${teacher.id}', '${c}', '2030-06-01', '10:00', '11:00', 1000, 'EUR', ${RATE});
  insert into public.courses (id, name, sport_id, location_id, coach_id, club_id, price, price_per_session, currency, eur_ron_rate_micros, recurrence_rule)
    values ('${offers.COURSE[c]}', 'Oferta', (select id from public.sports limit 1), '${place}', '${teacher.id}', '${c}', 1000, 1000, 'EUR', ${RATE}, '${RULE}');`).join("")}
  commit;`);

const asClub = caller(club, "CLUB", clubId, null);
const asOwner = caller(owner, "COACH", null, ownedId);
const asTeacher = caller(teacher, "COACH", null, null);
const callers: [string, ToolContext, string, Record<string, unknown>][] = [
  ["club account", asClub, clubId, {}],
  ["coach acting for the owned club", asOwner, ownedId, { as: "club" }],
  ["coach who owns the club", asOwner, ownedId, {}],
  ["coach of the offer", asTeacher, clubId, {}],
];

const options = { sanitizeOps: false, sanitizeResources: false };
for (const kind of ["ACTIVITY", "COURSE"] as const) {
  const table = kind === "ACTIVITY" ? "activities" : "courses";
  const tool = kind === "ACTIVITY" ? "update_activity" : "update_course";
  const priceField = kind === "ACTIVITY" ? "price" : "pricePerSession";
  const set = (id: string, status: string | null, currency = "EUR", rate: number | null = RATE) =>
    sql(`begin; set local session_replication_role = replica;
      update public.${table} set name = 'Oferta', capacity = null, price = 1000, ${kind === "COURSE" ? "price_per_session = 1000," : ""}
        currency = '${currency}', eur_ron_rate_micros = ${rate} where id = '${id}';
      delete from public.mcp_action_log where user_id in ('${club.id}', '${owner.id}', '${teacher.id}');
      delete from public.enrollments where entity_id = '${id}';
      ${status ? `insert into public.enrollments (kind, entity_id, child_id, status) values ('${kind}', '${id}', '${child}', '${status}');` : ""}
      commit;`);
  const terms = (id: string) =>
    sql(`select concat_ws('|', price, currency, coalesce(eur_ron_rate_micros::text, '-')) from public.${table} where id = '${id}'`);

  for (const [label, ctx, organizer, as] of callers) {
    const id = offers[kind][organizer];
    const update = (args: Record<string, unknown>) => call(ctx, tool, { id, ...args, ...as });
    for (const status of ["ACTIVE", "PENDING"]) {
      Deno.test(`${kind}, ${label}, ${status}: the rate and the price in lei stay`, options, async () => {
        await set(id, status);
        for (
          const change of [
            { eurRonRateMicros: 20_000_000 },
            { eurRonRateMicros: 20_000_000, name: "Alt nume" },
            { eurRonRateMicros: 20_000_000, currency: "EUR" },
            { currency: "RON" },
            { [priceField]: 2000 },
          ]
        ) {
          assertEquals((await update(change)).code, "LOCKED");
        }
        assertEquals(await sql(`select name from public.${table} where id = '${id}'`), "Oferta");
        for (
          const change of [
            { name: "Nume nou" },
            { description: "Text nou" },
            { capacity: 12 },
            { eurRonRateMicros: RATE, name: "Nume nou 2" },
            { eurRonRateMicros: RATE },
            { currency: "EUR", name: "Nume nou 3" },
            { eurRonRateMicros: null, name: "Nume nou 4" },
            { currency: "EUR", [priceField]: 1000, eurRonRateMicros: RATE },
            ...(kind === "ACTIVITY" ? [{ activityDate: "2030-06-02" }] : []),
          ]
        ) {
          assertEquals((await update(change)).id, id);
          assertEquals(await terms(id), `1000|EUR|${RATE}`);
        }
      });
    }
    for (const status of [null, "CANCELLED"]) {
      Deno.test(`${kind}, ${label}, ${status ?? "no"} enrollment: the terms stay editable`, options, async () => {
        await set(id, status);
        for (
          const [change, expected] of [
            [{ eurRonRateMicros: 5_100_000 }, "1000|EUR|5100000"],
            [{ currency: "EUR" }, `1000|EUR|${BNR_RATE}`],
            [{ currency: "RON" }, "1000|RON|-"],
            [{ currency: "EUR", eurRonRateMicros: 4_900_000 }, "1000|EUR|4900000"],
            [{ currency: "RON", [priceField]: 5000 }, "5000|RON|-"],
            [{ currency: "EUR", [priceField]: 1000 }, `1000|EUR|${BNR_RATE}`],
          ] as [Record<string, unknown>, string][]
        ) {
          assertEquals((await update(change)).id, id);
          assertEquals(await terms(id), expected);
        }
      });
    }
    Deno.test(`${kind}, ${label}: an enrolled RON offer keeps its terms`, options, async () => {
      await set(id, "ACTIVE", "RON", null);
      assertEquals((await update({ currency: "EUR" })).code, "LOCKED");
      assertEquals((await update({ currency: "RON", eurRonRateMicros: 20_000_000, name: "Nume RON" })).id, id);
      assertEquals(await terms(id), "1000|RON|-");
    });
  }
}

Deno.test("ACTIVITY, club account: a failed enrollment check refuses a new rate", options, async () => {
  const id = offers.ACTIVITY[clubId];
  await sql(`delete from public.enrollments where entity_id = '${id}';
    update public.activities set price = 1000, currency = 'EUR', eur_ron_rate_micros = ${RATE} where id = '${id}';
    revoke execute on function public.club_activity_enrollment_counts(uuid) from authenticated;`);
  try {
    for (const change of [{ eurRonRateMicros: 20_000_000 }, { currency: "EUR" }]) {
      assertEquals((await call(asClub, "update_activity", { id, ...change })).code, "ENROLLMENTS_CHECK");
    }
    assertEquals(await sql(`select eur_ron_rate_micros from public.activities where id = '${id}'`), String(RATE));
  } finally {
    await sql("grant execute on function public.club_activity_enrollment_counts(uuid) to authenticated");
  }
});

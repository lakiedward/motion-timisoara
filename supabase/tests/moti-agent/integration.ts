import { createHandler } from "./functions/moti-agent/handler.ts";
import {
  createSessionPlan,
  offlineMetering,
} from "./functions/_shared/moti-agent/luna.ts";
import {
  type OperationContext,
  prepareOperation,
} from "./functions/_shared/moti-agent/operations.ts";
import { atomicOffers } from "./functions/moti-agent/atomic.ts";
import {
  parseDraft,
  route,
} from "./functions/_shared/moti-agent/offer-catalog.ts";
const [container] = Deno.args;
function check(value: unknown): asserts value {
  if (!value) throw Error("assertion failed");
}
check(/^motion-agent-[a-f0-9]{32}$/.test(container));
const quote = (s: string) => "'" + s.replaceAll("'", "''") + "'";
const json = (o: unknown) => quote(JSON.stringify(o)) + "::jsonb";
async function sql(q: string) {
  const result = await new Deno.Command("docker", {
    args: [
      "exec",
      container,
      "psql",
      "-XAtq",
      "-U",
      "supabase_admin",
      "-d",
      "agent_test",
      "-v",
      "ON_ERROR_STOP=1",
      "-c",
      q,
    ],
  }).output();
  if (!result.success) throw Error(new TextDecoder().decode(result.stderr));
  return JSON.parse(new TextDecoder().decode(result.stdout).trim() || "null");
}
const sport = crypto.randomUUID(),
  clubLoc = crypto.randomUUID(),
  loc = crypto.randomUUID(),
  coach = crypto.randomUUID(),
  club = crypto.randomUUID(),
  owner = crypto.randomUUID();
await sql(`begin;
set local session_replication_role=replica;
insert into auth.users(id,email) values ('${coach}','${coach}@local.test'),('${owner}','${owner}@local.test');
insert into public.profiles(id,email,name,role,enabled) values ('${coach}','${coach}@local.test','Test','COACH',true),('${owner}','${owner}@local.test','Test','CLUB',true);
insert into public.coach_profiles(id,user_id) values(gen_random_uuid(),'${coach}');
insert into public.clubs(id,name,owner_user_id,approved_at) values('${club}','Test','${owner}',now());
insert into public.locations(id,name,type,created_by_user_id,is_active) values('${loc}','Test','POOL','${coach}',true);
insert into public.club_coaches(club_id,coach_profile_id,is_head) select '${club}',id,false from public.coach_profiles where user_id='${coach}';
insert into public.locations(id,name,type,club_id,is_active) values('${clubLoc}','Club pool','POOL','${club}',true);
insert into public.sports(id,code,name) values('${sport}','${
  sport.slice(0, 8)
}','Test');
insert into private.agent_budget values('${coach}',100,200),('${club}',100,200); commit;`);
for (const role of ["CLUB", "COACH"] as const) {
  const camp = role === "CLUB",
    userId = camp ? owner : coach,
    payer = camp ? club : coach;
  const pair = quote(userId) + "," + quote(payer);
  const tool = camp ? "save_camp" : "save_course";
  const fee = [{ name: "Tabără", amount: 150000 }];
  const args = camp
    ? {
      title: "Vara",
      periodStart: "2027-07-01",
      periodEnd: "2027-07-07",
      capacity: 30,
      currency: "RON",
      depositMode: "PERCENT",
      depositValue: 30,
      allowCash: true,
      agePrices: [{ ageFrom: 7, ageTo: 9, components: fee }],
      adultPrice: fee,
      rules: "Respectăm natura.",
    }
    : {
      name: "Înot",
      currency: "RON",
      pricePerSession: 5000,
      schedule: [{ weekday: 2, start: "18:00", end: "19:00" }],
    };
  const state = (op: string, data: unknown) =>
    sql(`select public.moti_agent_state(${pair},${quote(op)},${json(data)})`);
  const heroFileId = crypto.randomUUID();
  let calls = 0, unknown = false;
  let lost = true, interrupt = true;
  const planner = createSessionPlan({
    enabled: true,
    ...offlineMetering,
    send: () => {
      calls++;
      if (unknown) throw Error("timeout");
      return Promise.resolve({
        status: "completed",
        usage: { input_tokens: 100, output_tokens: 30 },
        output: [{
          type: "message",
          content: [{
            type: "output_text",
            text: JSON.stringify({
              operations: [{
                tool,
                intent: "create",
                args: JSON.stringify(args),
                usePreference: !camp,
              }],
            }),
          }],
        }],
      });
    },
  });
  const dialogue = createSessionPlan({
    enabled: true,
    localDialogue: true,
    ...offlineMetering,
    send: () => {
      throw Error("offline");
    },
  });
  const handler = createHandler({
    enabled: () => true,
    authenticate: () => Promise.resolve({ role, userId, payer, state }),
    plan: (input, meter, session) => {
      return (input.draft?.tool === "save_activity" ? dialogue : planner)(
        input,
        meter,
        session,
      );
    },
    atomic: atomicOffers({
      revision: (_, draft) =>
        sql(`select to_json(private.agent_revision(${pair},${json(draft)}))`),
      async prepare(_, draft) {
        const validated = parseDraft(draft);
        const x = validated.args;
        if (draft.tool === "save_activity") {
          check(
            route(validated).name ===
              (x.intent === "create" ? "create_activity" : "update_activity"),
          );
        } else if (!camp) {
          check(
            route(validated).name ===
              (x.intent === "create" ? "create_course" : "update_course"),
          );
        }
        if (x.intent === "update") {
          return {
            draft: { tool: draft.tool, args: x },
            version: JSON.stringify(x),
            summary: draft.tool === "save_activity"
              ? "Modifică activitatea"
              : String(x.title ?? x.name),
            effects: Object.entries(x).filter(([k]) =>
              k !== "intent" && k !== "id"
            ).map(([k, v]) => k + " = " + String(v)),
          };
        }
        const ctx = {
          role,
          userId,
          clubId: camp ? club : null,
          clubPending: false,
          resolveFile: () =>
            Promise.resolve({
              file: new File([new Uint8Array([255, 216, 255, 1])], "test.jpg", {
                type: "image/jpeg",
              }),
            }),
        } as unknown as OperationContext;
        return await prepareOperation(ctx, draft);
      },
      hero(_, draft) {
        check(draft.args.heroFileId === heroFileId);
        return Promise.resolve("fixture/" + heroFileId + ".jpg");
      },
      async write(_, id) {
        const receipt = await sql(
          `select private.agent_write(${pair},${quote(id)})`,
        );
        if (lost && receipt.status === "partial") {
          lost = false;
          throw Error("lost reply");
        }
        return receipt;
      },
      async verify(_, id) {
        if (interrupt) {
          interrupt = false;
          throw Error("read failure");
        }
        return await sql(`select private.agent_verify(${pair},${quote(id)})`);
      },
    }),
  });
  const request = async (action: string, data: object = {}, status = 200) => {
    const res = await handler(
      new Request("http://localhost", {
        method: "POST",
        body: JSON.stringify({
          action,
          accountId: userId,
          requestId: crypto.randomUUID(),
          ...data,
        }),
      }),
    );
    const body = await res.json();
    if (res.status !== status) throw Error(action + JSON.stringify(body));
    return body.data ?? body.error;
  };
  if (!camp) await request("memory.set", { locationId: loc });
  await sql(`update private.agent_budget set budget=1 where payer='${payer}'`);
  check(
    (await request("plan", { message: "Curs 50 lei" }, 429)).code === "LIMIT",
  );
  await sql(
    `update private.agent_budget set budget=100 where payer='${payer}'`,
  );
  check(calls === 0);
  const plan = await request("plan", {
    message: camp
      ? "Tabără 1500 lei adult și copil, avans 30%"
      : "Curs 50 lei la locația preferată",
  });
  check(plan.draft.tool === tool && plan.draft.args.intent === "create");
  const draft = {
    tool,
    args: {
      ...plan.draft.args,
      heroFileId,
      ...(!camp ? { sportId: sport } : {}),
    },
  };
  await request("prepare", {
    draft: { tool, args: { ...draft.args, intent: "update" } },
  }, 400);
  const invalid = await state("prepare", {
    requestId: crypto.randomUUID(),
    digest: "bad",
    preview: { draft: { tool, args: { ...draft.args, intent: "update" } } },
  });
  await request("confirm", { confirmationId: invalid.confirmationId }, 409);
  const preview = await request("prepare", { draft });
  const key = { confirmationId: preview.confirmationId };
  await request("confirm", key, 503);
  const partial = await request("confirm", key);
  check(partial.status === "partial");
  const done = await request("confirm", key);
  console.log(role, done);
  check(done.status === "succeeded" && done.result.id === partial.result.id);
  const id = done.result.id;
  check((await request("confirm", key)).result.id === id);
  check(
    camp
      ? done.result.adultPrice === 150000 && done.result.depositValue === 30 &&
        done.result.capacity === 30
      : done.result.locationId === loc && done.result.sessions >= 8 &&
        done.result.price === 5000,
  );
  const table = camp ? "camps" : "courses", field = camp ? "title" : "name";
  check(
    await sql(
      `select count(*) from public.${table} where ${
        camp ? "club_id" : "coach_id"
      }='${payer}'`,
    ) === 1,
  );
  const edit = { tool, args: { id, intent: "update", [field]: "Editat" } };
  const prepare = async () => ({
    confirmationId: (await request("prepare", { draft: edit })).confirmationId,
  });
  const stale = await prepare();
  await sql(`update public.${table} set ${field}='Extern' where id='${id}'`);
  check((await request("confirm", stale, 409)).code === "STALE");
  check((await request("confirm", await prepare())).result[field] === "Editat");
  const activityArgs = {
    intent: "create",
    name: "Atelier",
    ...(camp ? { description: "Atelier sportiv", ageFrom: 7, ageTo: 12 } : {}),
    sportId: sport,
    locationId: camp ? clubLoc : loc,
    ...(camp ? { coachId: coach } : {}),
    activityDate: "2027-07-12",
    startTime: "10:00",
    endTime: "11:30",
    capacity: 12,
    price: 7500,
    currency: "RON",
    heroFileId,
    active: false,
  };
  const activity = (args: object, status = 200) =>
    request("prepare", { draft: { tool: "save_activity", args } }, status);
  await activity({ ...activityArgs, endTime: "09:00" }, 503);
  await activity({ ...activityArgs, locationId: camp ? loc : clubLoc }, 503);
  if (camp) await activity({ ...activityArgs, coachId: owner }, 503);
  const old = await activity(activityArgs);
  await sql(
    `update public.locations set name='Changed' where id='${activityArgs.locationId}'`,
  );
  check(
    (await request("confirm", { confirmationId: old.confirmationId }, 409))
      .code === "STALE",
  );
  const fresh = await activity(activityArgs);
  const token = { confirmationId: fresh.confirmationId };
  lost = true;
  interrupt = true;
  await request("confirm", token, 503);
  const pending = await request("confirm", token);
  check(pending.status === "partial");
  const record = quote(pending.result.id);
  for (
    const [field, original, other] of [
      ["description", "'Atelier sportiv'", "'Extern'"],
      ["age_from", "7", "8"],
      ["age_to", "12", "14"],
    ]
  ) {
    const changedValue = camp ? "null" : other;
    await sql(
      `update public.activities set ${field}=${changedValue} where id=${record}`,
    );
    const retry = await request("confirm", token);
    check(retry.status === "partial" && retry.result.id === pending.result.id);
    check(
      await sql(
        `select to_json(${field} is not distinct from ${changedValue}) from public.activities where id=${record}`,
      ),
    );
    await sql(
      `update public.activities set ${field}=${
        camp ? original : "null"
      } where id=${record}`,
    );
  }
  const verified = await request("confirm", token);
  const row = verified.result;
  check(
    verified.status === "succeeded" && row.id === pending.result.id &&
      row.name === activityArgs.name &&
      row.paymentRecipient === role && row.coachId === coach &&
      row.clubId === (camp ? club : null) &&
      row.locationId === activityArgs.locationId &&
      row.activityDate === activityArgs.activityDate &&
      row.price === 7500 && row.capacity === 12 && row.startTime === "10:00" &&
      row.endTime === "11:30" && !row.active,
  );
  check((await request("confirm", token)).result.id === row.id);
  check(
    await sql(
      `select count(*) from public.activities where location_id='${activityArgs.locationId}'`,
    ) === 1,
  );
  const rename = { intent: "update", id: row.id, name: "Atelier nou" };
  const previous = await activity(rename);
  await sql(`update public.activities set name='Extern' where id='${row.id}'`);
  check(
    (await request("confirm", { confirmationId: previous.confirmationId }, 409))
      .code === "STALE",
  );
  const changed = await request("confirm", {
    confirmationId: (await activity(rename)).confirmationId,
  });
  check(
    changed.result.id === row.id && changed.result.name === rename.name &&
      changed.result.price === 7500,
  );
  console.log(role, "activity", changed.result);
  const alternate = crypto.randomUUID();
  await sql(
    `insert into public.locations(id,name,type,created_by_user_id,club_id,is_active) values('${alternate}','Second','POOL','${userId}',${
      camp ? quote(club) : "null"
    },true)`,
  );
  const target = { intent: "update", id: row.id };
  const propose = async (patch: object) => ({
    confirmationId: (await activity({ ...target, ...patch })).confirmationId,
  });
  const conversation = { tool: "save_activity", args: target };
  const suggestion = await request("plan", {
    message: "mai bine 60 de lei",
    draft: conversation,
  });
  check(
    suggestion.draft.args.price === 6000 && suggestion.draft.args.id === row.id,
  );
  const oldTab = await propose({ price: 6000 });
  check(
    (await request("plan", { message: "anulează", draft: suggestion.draft }))
      .cancelled,
  );
  await request("confirm", oldTab, 409);
  check((await request("cancel", oldTab)).status === "cancelled");
  const cancelled = await propose({ price: 1 });
  await request("cancel", cancelled);
  await request("confirm", cancelled, 409);
  const replaced = await propose({ price: 2 });
  const editFields = {
    activityDate: "2027-07-14",
    startTime: "14:00",
    endTime: "15:45",
    locationId: alternate,
    capacity: 16,
    price: 8900,
  };
  const next = await propose(editFields);
  await request("confirm", replaced, 409);
  const updated = (await request("confirm", next)).result;
  const expected = { ...changed.result, ...editFields };
  check(Object.entries(expected).every(([k, v]) => updated[k] === v));
  const duration =
    (await request("confirm", await propose({ endTime: "16:00" }))).result;
  check(
    Object.entries({ ...expected, endTime: "16:00" }).every(([k, v]) =>
      duration[k] === v
    ),
  );
  await activity({ ...target, startTime: "17:00" }, 409);
  await activity({ ...target, locationId: camp ? loc : clubLoc }, 409);
  await activity({ ...target, activityDate: "2027-02-29" }, 400);
  await activity({ ...target, coachId: owner }, 400);
  const expired = await propose({ price: 3 });
  await sql(
    `update private.agent_request set expires=now()-interval '1 minute' where token='${expired.confirmationId}'`,
  );
  await request("confirm", expired, 409);
  const locked = await propose({ price: 9000 });
  await sql(`begin; set local session_replication_role=replica;
    insert into public.enrollments(kind,entity_id,child_id,status) values
    ('ACTIVITY','${row.id}',gen_random_uuid(),'PENDING'),('ACTIVITY','${row.id}',gen_random_uuid(),'ACTIVE'); commit;`);
  check((await request("confirm", locked, 409)).code === "STALE");
  for (
    const patch of [{ capacity: 1 }, { price: 8000 }, {
      locationId: row.locationId,
    }]
  ) await activity({ ...target, ...patch }, 409);
  const kept =
    (await request("confirm", await propose({ capacity: null }))).result;
  check(
    kept.capacity === null && kept.price === 8900 &&
      kept.locationId === alternate,
  );
  console.log(
    role,
    "activity edits, untouched fields, enrollment locks, cancel, expiry, replacement OK",
  );
  const superseded = await propose({ capacity: 3 });
  unknown = true;
  await request("plan", { message: "Curs 50 lei" }, 503);
  await request("confirm", superseded, 409);
  const usage = await request("usage");
  check(
    usage.billableBani === 0 && usage.unknownCost && usage.reservedBani > 0 &&
      usage.usedBani === 1,
  );
  console.log("Unknown cost held", usage.reservedBani);
  console.log(role, "retry, readback, stale, rename OK");
}

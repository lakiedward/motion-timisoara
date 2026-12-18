import { createClient } from "npm:@supabase/supabase-js@2.108.2";
import { strict as assert } from "node:assert";
import {
  createMediaHandler,
  type MediaSession,
} from "../../functions/_shared/moti-agent/media-handler.ts";
import { motionStorage } from "../../functions/_shared/moti-agent/motion-storage.ts";
import {
  executeOperation,
  type Prepared,
  prepareOperation,
} from "../../functions/_shared/moti-agent/operations.ts";
import { bearerToken } from "../../functions/mcp/context.ts";
import { digest } from "../../functions/_shared/moti-agent/offer-files.ts";

const url = "http://127.0.0.1:57321";
const anon = Deno.env.get("LOCAL_ANON")!;
const uuid = () => crypto.randomUUID();
const key = await crypto.subtle.generateKey(
  { name: "HMAC", hash: "SHA-256" },
  false,
  ["sign", "verify"],
);
const handlerURL = new URL(Deno.args[0]);
assert(
  handlerURL.protocol === "file:" && !handlerURL.host &&
    handlerURL.pathname.endsWith("/handler.ts"),
);
const { createHandler } = await import(handlerURL.href);
const client = () =>
  createClient(url, anon, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
      detectSessionInUrl: false,
    },
  });
async function sql(statement: string) {
  const p = new Deno.Command("docker", {
    args: [
      "exec",
      "-i",
      "supabase_db_matei-files1812",
      "psql",
      "-XqAt",
      "-U",
      "postgres",
      "-d",
      "postgres",
      "-v",
      "ON_ERROR_STOP=1",
    ],
    stdin: "piped",
    stdout: "piped",
    stderr: "piped",
  }).spawn();
  const w = p.stdin.getWriter();
  await w.write(new TextEncoder().encode(statement));
  await w.close();
  const r = await p.output();
  assert(r.success, "Local fixture SQL failed");
  return new TextDecoder().decode(r.stdout).trim();
}
assert.equal(
  await sql("select current_setting('cron.launch_active_jobs')"),
  "off",
);
const png = Uint8Array.from(
  atob(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=",
  ),
  (c) => c.charCodeAt(0),
);
const pdf = new TextEncoder().encode("%PDF-1.4\n% synthetic\n%%EOF");
let lostReceipt = false;
async function authenticate(
  req: Request,
): Promise<(MediaSession & { state: MediaSession["mediaState"] }) | null> {
  const token = bearerToken(req);
  if (!token) return null;
  const db = createClient(url, anon, {
    global: { headers: { Authorization: "Bearer " + token } },
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const user = (await db.auth.getUser(token)).data.user;
  const claims = (await db.auth.getClaims(token)).data?.claims;
  if (
    !user || claims?.sub !== user.id || claims.role !== "authenticated" ||
    claims.client_id
  ) return null;
  const userId = user.id;
  const p = (await db.rpc("my_profile")).data?.[0];
  const club = (await db.rpc("my_club")).data?.[0];
  if (
    p?.id !== userId || !p.enabled || p.deleted_at ||
    !["COACH", "CLUB"].includes(p.role) ||
    p.role === "CLUB" && !club?.approved_at
  ) return null;
  const clubId = p.role === "CLUB" ? club.id : null, payer = clubId ?? userId;
  return {
    userId,
    role: p.role,
    clubId,
    payer,
    clubPending: false,
    db,
    name: "",
    email: "",
    clientId: "moti-agent",
    siteUrl: url,
    now: () => new Date(),
    invoke: () => {
      throw Error("disabled");
    },
    async mediaState(op, data) {
      const result = await journal("moti_media_state", op, data);
      if (op === "finish" && lostReceipt) {
        lostReceipt = false;
        throw Error("Lost local receipt response");
      }
      return result;
    },
    state: (op, data) => journal("moti_agent_state", op, data),
  };
  async function journal(
    fn: string,
    op: string,
    data: Record<string, unknown>,
  ) {
    const value = JSON.stringify(data).replaceAll("'", "''");
    return JSON.parse(
      await sql(
        "select public." + fn + "('" + userId + "','" + payer + "','" + op +
          "','" + value + "'::jsonb)",
      ),
    );
  }
}
const media = createMediaHandler({ enabled: () => true, key, authenticate });
const disabled = createMediaHandler({
  enabled: () => false,
  key,
  authenticate,
});
assert.equal(
  (await disabled(new Request(url + "/moti-agent/files"))).status,
  404,
);
const offers = createHandler({
  enabled: () => true,
  authenticate,
  operations: {
    prepareOperation: (s: MediaSession, d: Prepared["draft"]) =>
      prepareOperation(motionStorage(s, key).ctx, d),
    executeOperation: (s: MediaSession, p: Prepared, id: string) =>
      executeOperation(
        {
          ...motionStorage(s, key).ctx,
          verifyClaim: async (b) =>
            b.confirmationId === id && b.version === p.version &&
            await sql(
                "select state from private.agent_request where token='" + id +
                  "' and actor='" + s.userId + "' and payer='" + s.payer + "'",
              ) === "running",
        },
        p,
        id,
      ),
  },
});
let other: MediaSession | undefined;
for (
  const [role, kind] of [["COACH", "COURSE"], ["CLUB", "CAMP"], [
    "COACH",
    "CAMP",
  ]] as const
) {
  const camp = kind === "CAMP", stem = kind.toLowerCase(), table = stem + "s";
  const locationId = uuid(), sportId = uuid();
  const credentials = { email: uuid() + "@local.test", password: uuid() };
  const auth = await client().auth.signUp(credentials);
  assert(auth.data.session, "local signup failed");
  let token = auth.data.session.access_token;
  const accountId = auth.data.session.user.id;
  const payer = role === "CLUB" ? uuid() : accountId;
  await sql(`begin;set local session_replication_role=replica;
update public.profiles set role='${role}',enabled=true where id='${accountId}';
${
    role === "CLUB"
      ? `insert into public.clubs(id,name,owner_user_id,approved_at) values('${payer}','Local','${accountId}',now());`
      : `insert into public.coach_profiles(id,user_id) values(gen_random_uuid(),'${accountId}');`
  }
insert into public.locations(id,name,type,created_by_user_id,is_active) values('${locationId}','Test','POOL','${accountId}',true);
insert into public.sports(id,code,name) values('${sportId}','${
    sportId.slice(0, 8)
  }','Test');
insert into private.agent_budget values('${payer}',100,200);commit;`);
  const request = (body: FormData | string, path: string) =>
    new Request(url + "/moti-agent" + path, {
      method: "POST",
      headers: {
        Authorization: "Bearer " + token,
        ...(typeof body === "string"
          ? { "Content-Type": "application/json" }
          : {}),
      },
      body,
    });
  const select = async (
    purpose: string,
    id?: string,
    requestId = uuid(),
    bytes = purpose === "rules" ? pdf : png,
  ) => {
    const form = new FormData();
    for (
      const [k, v] of Object.entries({
        accountId,
        requestId,
        table,
        purpose,
        ...(id ? { id } : {}),
        ...(purpose === "gallery" ? { consent: "true" } : {}),
      })
    ) form.set(k, v);
    form.set(
      "file",
      new File([bytes], purpose === "rules" ? "test.pdf" : "test.png", {
        type: purpose === "rules" ? "application/pdf" : "image/png",
      }),
    );
    return await (await media(request(form, "/files"))).json();
  };
  const call = async (body: Record<string, unknown>, creation = false) => {
    const response = await (creation ? offers : media)(
      request(
        JSON.stringify({ requestId: uuid(), accountId, ...body }),
        creation ? "" : "/media",
      ),
    );
    return await response.json();
  };
  const save = async (tool: string, args: Record<string, unknown>) => {
    const creation = tool.startsWith("save_");
    const preview = await call(
      { action: "prepare", draft: { tool, args } },
      creation,
    );
    assert(preview.ok, "prepare " + tool + " " + preview.error?.code);
    const confirm = {
      action: "confirm",
      confirmationId: preview.data.confirmationId,
    };
    if (tool === "set_rules_file") {
      lostReceipt = true;
      assert(!(await call(confirm)).ok);
      assert.equal(lostReceipt, false);
    }
    if (creation) assert(!(await call(confirm, false)).ok);
    const results = await Promise.all([
      call(confirm, creation),
      call(confirm, creation),
    ]);
    const done = results.find((r) => r.ok);
    assert.equal(
      done?.data.status,
      "succeeded",
      tool + " confirm " + results.map((r) => r.error?.code),
    );
    assert.deepEqual(await call(confirm, creation), done);
    return { id: done.data.result.id, confirm };
  };
  const rid = uuid();
  const hero = await select("hero", undefined, rid);
  assert(hero.ok, "hero selection");
  assert.deepEqual(await select("hero", undefined, rid), hero);
  assert(
    !(await select("hero", undefined, rid, new Uint8Array([...png, 0]))).ok,
  );
  const title = "Local " + uuid();
  const components = [{ name: "Test", amount: 1000 }];
  const { id, confirm } = await save(
    "save_" + stem,
    camp
      ? {
        intent: "create",
        heroFileId: hero.data.fileId,
        title,
        periodStart: "2027-07-01",
        periodEnd: "2027-07-03",
        capacity: 20,
        adultPrice: components,
        agePrices: [{ ageFrom: 7, ageTo: 9, components }],
        rules: "Text local",
      }
      : {
        intent: "create",
        heroFileId: hero.data.fileId,
        name: title,
        sportId,
        locationId,
        currency: "RON",
        pricePerSession: 5000,
        schedule: [{ weekday: 2, start: "18:00", end: "19:00" }],
      },
  );
  const photo = await select("gallery", id);
  assert(photo.ok, "gallery selection");
  const draft = {
    tool: "add_gallery_photo",
    args: { kind, id, fileId: photo.data.fileId, consent: true },
  };
  assert(!(await call({ action: "prepare", draft, accountId: uuid() })).ok);
  assert(
    !(await call({
      action: "prepare",
      draft: { ...draft, args: { ...draft.args, consent: false } },
    })).ok,
  );
  assert(
    !(await call({
      action: "prepare",
      draft: { ...draft, args: { ...draft.args, fileId: hero.data.fileId } },
    })).ok,
  );
  const expired = await call({ action: "prepare", draft });
  assert(expired.ok);
  await sql(
    "update private.agent_request set expires=now()-interval '1 minute' where token='" +
      expired.data.confirmationId + "'",
  );
  assert(
    !(await call({
      action: "confirm",
      confirmationId: expired.data.confirmationId,
    })).ok,
  );
  const cancelled = await call({ action: "prepare", draft });
  assert(
    (await call({
      action: "cancel",
      confirmationId: cancelled.data.confirmationId,
    })).ok,
  );
  assert(
    !(await call({
      action: "confirm",
      confirmationId: cancelled.data.confirmationId,
    })).ok,
  );
  const gallery = await save("add_gallery_photo", {
    kind,
    id,
    fileId: photo.data.fileId,
    consent: true,
  });
  const rules = await select("rules", id);
  assert(rules.ok, "PDF selection");
  const doc = await save("set_rules_file", {
    kind,
    id,
    fileId: rules.data.fileId,
  });
  const next = await client().auth.signInWithPassword(credentials);
  assert(next.data.session && next.data.session.access_token !== token);
  token = next.data.session.access_token;
  const fresh = await authenticate(request("", ""));
  assert(fresh);
  for (const c of [confirm, gallery.confirm, doc.confirm]) {
    assert.equal((await call(c, c === confirm)).data.result.id, id);
  }
  const { db } = fresh;
  const saved =
    (await db.from(table).select("*").eq(camp ? "title" : "name", title)
      .single()).data;
  assert.equal(saved?.id, id);
  assert.equal(await motionStorage(fresh, key).purge(), 0);
  assert.equal(
    await sql(
      "select count(*) from storage.objects where name like '" +
        id + "/%'",
    ),
    "3",
  );
  if (camp) assert.equal(saved?.rules, "Text local");
  const photoRow =
    (await db.from(stem + "_photos").select("storage_path").eq(stem + "_id", id)
      .single()).data;
  const files = [[stem + "-photos", saved!.hero_photo_storage_path], [
    stem + "-photos",
    photoRow!.storage_path,
  ], [stem + "-rules", saved!.rules_file_storage_path]];
  const folder = [accountId, role, payer].join("/");
  if (other) {
    assert(
      (await other.db.storage.from("moti-stage").download(folder + "/" + rid))
        .error,
    );
  }
  other = fresh;
  await sql(
    "begin;set local storage.allow_update_query='true';update storage.objects set created_at=now()-interval '16 minutes' where bucket_id='moti-stage' and name like '" +
      folder + "/%';commit;",
  );
  assert.equal(await motionStorage(fresh, key).purge(), 3);
  assert.equal(
    (await db.storage.from("moti-stage").list(folder)).data?.length,
    0,
  );
  for (const [bucket, path] of files) {
    const object = await db.storage.from(bucket).download(path);
    assert(object.data, "saved bytes " + bucket);
    assert.equal(
      await digest(new Uint8Array(await object.data.arrayBuffer())),
      await digest(bucket === stem + "-rules" ? pdf : png),
    );
  }
  console.log(
    role,
    kind,
    "OK Auth, Storage, offer + hero, gallery, PDF, concurrent replay, new session, cleanup",
  );
}

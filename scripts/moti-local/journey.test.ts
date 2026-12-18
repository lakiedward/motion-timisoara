import { assertEquals, assertRejects, assertThrows } from "https://deno.land/std@0.177.0/testing/asserts.ts";
import type { OperationContext } from "../../supabase/functions/_shared/moti-agent/operations.ts";
import { localJourney } from "./journey.ts";
import { localFiles, openLocal, purgeExpired, scope, selectionRoute } from "./store.ts";

const userId = crypto.randomUUID();
const clubId = crypto.randomUUID();
const image = new File([new Uint8Array([255, 216, 255, 4])], "a.jpg", { type: "image/jpeg" });
const photo = new File([new Uint8Array([255, 216, 255, 5])], "a.jpg", { type: "image/jpeg" });
const pdf = new File(["%PDF-1.7 synthetic"], "a.pdf", { type: "application/pdf" });
const item = [{ name: "Test", amount: 150000 }];
const camp = { title: "Test", periodStart: "2027-01-02", periodEnd: "2027-01-05",
  capacity: 30, adultPrice: item, agePrices: [{ ageFrom: 6, ageTo: 15, components: item }] };

function request(file: File, purpose: string, id?: string, accountId: string = userId, requestId?: string, table = "camps") {
  const form = new FormData();
  form.set("file", file);
  if (requestId) form.set("requestId", requestId);
  form.set("purpose", purpose);
  form.set("accountId", accountId);
  form.set("table", table);
  if (id) form.set("id", id);
  if (purpose === "gallery") form.set("consent", "true");
  return new Request("https://local.invalid/select", { method: "POST", body: form });
}

function connect(path: string, role: "COACH" | "CLUB", now: () => Date) {
  const db = openLocal(path);
  const ctx = {
    userId, role, clubId: role === "CLUB" ? clubId : null, clubPending: false, now,
    db: {
      from(table: string) {
        const query = {
          select: () => query,
          eq(_: string, value: string) {
            if (table.endsWith("_photos")) {
              const photos = {
                order: () => photos,
                data: db.prepare("select ticket as id from saved where parent=? and purpose='gallery'").all(value),
              };
              return photos;
            }
            const offer = db.prepare("select revision from offers where actor=? and id=? and target=?")
              .get(scope(ctx), value, table);
            return { maybeSingle: () => ({ data: offer ? {
              id: value, title: "Test", club_id: ctx.clubId, coach_id: userId, revision: offer.revision,
            } : null }) };
          },
        };
        return query;
      },
    },
  } as unknown as OperationContext;
  const route = selectionRoute(() => Promise.resolve(ctx), db);
  async function pick(file: File, purpose: string, id?: string, table = "camps") {
    const res = await route(request(file, purpose, id, userId, undefined, table));
    assertEquals(res.status, 200);
    return (await res.json()).data.fileId as string;
  }
  return { db, ctx, pick, route, ...localJourney(db, ctx) };
}

for (const role of ["COACH", "CLUB"] as const) {
  const base = { name: "Test", sportId: crypto.randomUUID(), locationId: crypto.randomUUID(),
    ...(role === "CLUB" ? { coachId: crypto.randomUUID() } : {}) };
  for (const [kind, table, fields] of [
    ["camp", "camps", camp],
    ["course", "courses", { ...base, pricePerSession: 500, schedule: [{ weekday: 1, start: "09:00", end: "10:00" }] }],
    ["activity", "activities", { ...base, price: 500, activityDate: "2027-04-04", startTime: "09:00", endTime: "10:00" }],
  ] as const) {
    Deno.test(role + " " + kind + " reopen, rollback, replay, remove only expired staging", async () => {
      const path = await Deno.makeTempFile();
      let time = Date.UTC(2026, 11, 18);
      const open = () => connect(path, role, () => new Date(time));
      let s = open();
      try {
        const requestId = crypto.randomUUID();
        const upload = (file: File) => s.route(request(file, "hero", undefined, userId, requestId, table));
        const first = await (await upload(image)).json();
        s.db.close();
        s = open();
        assertEquals(await (await upload(image)).json(), first);
        assertEquals((await upload(photo)).status, 409);
        assertEquals(s.db.prepare("select count(*) as n from stage").get()?.n, 1);
        const heroFileId = first.data.fileId;
        const draft = { tool: "save_" + kind, args: { ...fields, intent: "create", heroFileId } };
        s.db.close();
        s = open();
        const create = await s.prepare(draft);
        const duplicate = await s.prepare(draft);
        s.db.exec("create temp trigger fail before update of receipt on claims begin select raise(abort,'lost write'); end");
        await assertRejects(() => s.confirm(create.confirmationId), Error, "lost write");
        assertEquals(s.db.prepare("select count(*) as n from offers").get()?.n, 0);
        assertEquals(s.db.prepare("select count(*) as n from saved").get()?.n, 0);
        s.db.close();
        s = open();
        await s.confirm(create.confirmationId);
        s.db.close();
        s = open();
        const created = await s.confirm(create.confirmationId);
        const { id } = created;
        await assertRejects(() => s.confirm(duplicate.confirmationId));
        assertEquals(s.reopen(id).files.length, 1);
        const foreign = localJourney(s.db, role === "CLUB" ? { ...s.ctx, clubId: crypto.randomUUID() }
          : { ...s.ctx, userId: crypto.randomUUID() });
        assertThrows(() => foreign.reopen(id));
        await assertRejects(() => foreign.confirm(create.confirmationId));
        const missing = await request(photo, "gallery", id, userId, undefined, table).formData();
        missing.delete("consent");
        assertEquals((await s.route(new Request("https://local.invalid/select", {
          method: "POST", body: missing,
        }))).status, 400);
        assertEquals((await s.route(request(photo, "gallery", crypto.randomUUID()))).status, 400);
        for (const [file, purpose, tool] of [[photo, "gallery", "add_gallery_photo"], [pdf, "rules", "set_rules_file"]] as const) {
          const fileId = await s.pick(file, purpose, id, table);
          const args = { id, kind: kind.toUpperCase(), fileId, ...(purpose === "gallery" ? { consent: true } : {}) };
          const { confirmationId } = await s.prepare({ tool, args });
          s.db.close();
          s = open();
          s.db.exec("create temp trigger fail before update of receipt on claims begin select raise(abort,'lost file'); end");
          await assertRejects(() => s.confirm(confirmationId), Error, "lost file");
          assertEquals(s.reopen(id).files.length, purpose === "gallery" ? 1 : 2);
          s.db.close();
          s = open();
          const second = open();
          try {
            const both = await Promise.all([s.confirm(confirmationId), second.confirm(confirmationId)]);
            assertEquals(both, [{ id, fileId, purpose }, { id, fileId, purpose }]);
          } finally {
            second.db.close();
          }
          s.db.close();
          s = open();
          assertEquals(await s.confirm(confirmationId), { id, fileId, purpose });
        }
        time += 14 * 60_000;
        const fresh = await s.pick(image, "hero", undefined, table);
        time += 60_000;
        assertEquals(purgeExpired(s.db, new Date(time)), 3);
        assertEquals(purgeExpired(s.db, new Date(time)), 0);
        assertEquals((await upload(image)).status, 409);
        assertEquals((await localFiles(s.db, s.ctx).find(s.ctx, fresh))?.fileId, fresh);
        s.db.close();
        s = open();
        assertEquals(await s.confirm(create.confirmationId), created);
        const saved = s.reopen(id);
        assertEquals(saved.files.map(f => f.purpose), ["hero", "gallery", "rules"]);
        assertEquals(saved.files.map(f => f.bytes), await Promise.all([image, photo, pdf].map(async f =>
          new Uint8Array(await f.arrayBuffer()))));
        assertEquals(s.db.prepare("select count(*) as n from offers").get()?.n, 1);
      } finally {
        s.db.close();
        await Deno.remove(path);
      }
    });
  }

  Deno.test(role + " reject changed selection, expired claim and wrong account", async () => {
    const path = await Deno.makeTempFile();
    let time = Date.UTC(2026, 11, 18);
    const s = connect(path, role, () => new Date(time));
    try {
      assertEquals((await selectionRoute(() => Promise.resolve(null), s.db)(request(image, "hero"))).status, 401);
      assertEquals((await s.route(request(image, "hero", undefined, clubId))).status, 403);
      const heroFileId = await s.pick(image, "hero");
      const draft = { tool: "save_camp", args: { ...camp, intent: "create", heroFileId } };
      const { confirmationId, expiresAt } = await s.prepare(draft);
      s.db.prepare("update stage set bytes=?").run(new Uint8Array(await photo.arrayBuffer()));
      await assertRejects(() => s.confirm(confirmationId), Error, "Fișier indisponibil");
      s.db.prepare("update stage set bytes=?").run(new Uint8Array(await image.arrayBuffer()));
      time = expiresAt;
      await assertRejects(() => s.confirm(confirmationId), Error, "invalid claim");
      time += 10 * 60_000;
      assertEquals(purgeExpired(s.db, new Date(time)), 1);
      await assertRejects(() => s.prepare(draft));
      assertEquals(s.db.prepare("select count(*) as n from saved").get()?.n, 0);
    } finally {
      s.db.close();
      await Deno.remove(path);
    }
  });
}

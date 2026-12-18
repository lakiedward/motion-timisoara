import { assert, assertEquals, assertRejects } from "https://deno.land/std@0.177.0/testing/asserts.ts";
import { readOffers, operationCatalog, prepareOperation, executeOperation, type OperationContext, type Draft } from "./operations.ts";

import { invocation } from "./offer-catalog.ts";

const id = crypto.randomUUID();
const other = crypto.randomUUID();
const image = new File([new Uint8Array([255,216,255,1])], "test.jpg", { type: "image/jpeg" });
const pdf = new File(["%PDF-1.7 synthetic"], "test.pdf", { type: "application/pdf" });

function fixture(role: "COACH" | "CLUB") {
  const calls: string[] = [];
  const row: Record<string, unknown> = { id, club_id: role === "CLUB" ? other : null, coach_id: id,
    recurrence_rule: JSON.stringify({ daySchedules: { "1": { start: "09:00", end: "10:00" } } }),
    name: "Test", title: "Test", slug: "test", start_time: "09:00", end_time: "10:00", rules: "Text",
    rules_file_storage_path: null, hero_photo_storage_path: null, currency: "RON" };
  const ctx = {
    userId: id, role, clubId: row.club_id, clubPending: false, clientId: "test", siteUrl: "https://example.invalid",
    now: () => new Date("2026-12-01T10:00:00Z"),
    verifyClaim: () => Promise.resolve(true),
    resolveFile: ({ purpose }: { purpose: string }) => ({ file: purpose === "rules" ? pdf : image, consent: true }),
    db: {
      from: (table: string) => {
        const query = {
          select: () => query, eq: () => query, is: () => query, neq: () => query, order: () => query,
          gte: () => ({ count: 0 }), gt: () => ({ data: [] }), limit: () => ({ data: [] }),
          single: () => ({ data: row }), maybeSingle: () => ({ data: row }),
          insert: (value: object) => {
            if (table === "courses" || table === "activities") Object.assign(row, value);
            calls.push("insert " + table);
            return query;
          },
          update: (data: object) => { calls.push("update " + table); Object.assign(row, data); return query; },
          delete: () => { calls.push("delete " + table); return query; },
          data: [row],
        };
        return query;
      },
      rpc: (name: string, payload: { p_metadata?: object }) => {
        if (payload.p_metadata) Object.assign(row, payload.p_metadata);
        calls.push(name);
        return { data: name === "can_manage_photo_place" ? true : { photoId: id, position: 2 } }; },
      storage: { from: (bucket: string) => ({
        upload: () => { calls.push("upload " + bucket); return {}; },
        remove: () => ({ data: [{}] }), getPublicUrl: () => ({ data: { publicUrl: "test" } }),
      }) },
    },
  } as unknown as OperationContext;
  async function submit(draft: Draft) {
    const prepared = await prepareOperation(ctx, draft);
    return executeOperation(ctx, prepared, other);
  }
  return { ctx, row, calls, submit };
}

const item = [{ name: "Tabără", amount: 150000 }];
const camp = { title: "Tabără", periodStart: "2027-01-02", periodEnd: "2027-01-05",
  capacity: 30, depositMode: "PERCENT", depositValue: 30, adultPrice: item,
  agePrices: [{ ageFrom: 6, ageTo: 15, components: item }] };

for (const role of ["COACH", "CLUB"] as const) {
  for (const tool of ["save_course", "save_activity"]) {
    Deno.test(role + " rejects empty " + tool + " edits before confirmation", async () => {
      const { ctx, calls } = fixture(role);
      const draft = { tool, args: { intent: "update", id } };
      await assertRejects(() => prepareOperation(ctx, draft), Error, "Nu ai ales modificări");
      assertEquals(calls, []);
    });
  }

  Deno.test(role + " catalog and CRUD", async () => {
    const catalog = operationCatalog(role);
    assert(catalog.some((entry) => entry.tool === "save_course"));
    assert(!JSON.stringify(catalog).includes("heroImageUrl"));
    const base = { name: "Test", sportId: id, locationId: id, ...(role === "CLUB" ? { coachId: other } : {}) };
    for (const [kind, args, table] of [
      ["course", { ...base, pricePerSession: 500, schedule: [{ weekday: 1, start: "09:00", end: "10:00" }] }, "courses"],
      ["activity", { ...base, price: 500, activityDate: "2027-04-04", startTime: "09:00", endTime: "10:00" }, "activities"],
      ["camp", camp, "camps"],
    ] as const) {
      const { ctx, calls, submit } = fixture(role);
      const tool = "save_" + kind;
      const prepared = await prepareOperation(ctx, { tool, args: { ...args, intent: "create", heroFileId: id } });
      assertEquals(calls, []);
      assertEquals(invocation(prepared.draft, null).def.name, kind === "camp" ? "save_camp" : "create_" + kind);
      if (kind !== "camp") {
        assertEquals(invocation({ tool, args: { id, intent: "update", name: "Nou" } }, null).def.name, "update_" + kind);
      }
      for (const invalid of [
        { ...args, heroFileId: id },
        { ...args, heroFileId: id, intent: "update" },
        { ...args, intent: "update" },
        { ...args, heroFileId: id, intent: "create", id },
      ]) {
        const draft = { tool, args: invalid };
        await assertRejects(() => prepareOperation(ctx, draft));
        await assertRejects(() => executeOperation(ctx, { ...prepared, draft }, other));
      }
      assertEquals(calls, []);
      if (kind === "camp") assert(prepared.effects.some((e) => e.includes("450 RON, rest 1050 RON")));
      assertEquals((await executeOperation(ctx, prepared, other)).status, "succeeded");
      assert(calls.includes("upload " + kind + "-photos"));
      assertEquals((await submit({ tool, args: kind === "camp" ? { ...camp, intent: "update", id } : { intent: "update", id, name: "Nou" } })).status, "succeeded");
      assert(calls.includes(kind === "camp" ? "save_camp_offer" : "update " + table));
      await submit({ tool: "delete_" + kind, args: { id } });
      assert(calls.includes("delete " + table));
    }
  });

  Deno.test(role + " title only reloads prices and keeps rules and deposit", async () => {
    const { ctx, row, calls } = fixture(role);
    Object.assign(row, {
      pricing_mode: "by_age", period_start: camp.periodStart, period_end: camp.periodEnd,
      deposit_mode: "PERCENT", deposit_value: 30, allow_cash: true, rules_file_storage_path: id + "/original.pdf",
      camp_age_prices: [{ age_from: 6, age_to: 15, amount: 150000, components: item }],
      camp_adult_prices: { amount: 150000, components: item },
    });
    const detail = await readOffers(ctx, "camp", id) as Record<string, unknown>;
    assertEquals(detail.title, row.title);
    const prepared = await prepareOperation(ctx, { tool: "save_camp", args: { intent: "update", id, title: "Alt titlu" } });
    assertEquals(prepared.draft.args.agePrices, camp.agePrices);
    assertEquals(prepared.draft.args.adultPrice, item);
    for (const field of ["rules", "depositMode", "depositValue", "allowCash"]) assert(!(field in prepared.draft.args));
    assertEquals((await executeOperation(ctx, prepared, other)).status, "succeeded");
    assertEquals(calls, ["save_camp_offer", "insert mcp_action_log"]);
    row.deposit_value = 40;
    await assertRejects(() => executeOperation(ctx, prepared, other));
  });

  Deno.test(role + " PDF and gallery require selected bytes", async () => {
    const { ctx, row, submit, calls } = fixture(role);
    const args = { id, kind: "CAMP", fileId: other };
    await submit({ tool: "set_rules_file", args });
    assertEquals(row.rules, "Text");
    assertEquals(row.rules_file_name, "test.pdf");
    await submit({ tool: "remove_rules_file", args: { id, kind: "CAMP" } });
    assertEquals(row.rules_file_name, null);
    await submit({ tool: "add_gallery_photo", args: { ...args, consent: true } });
    assert(calls.includes("add_gallery_photo"));
    await submit({ tool: "move_gallery_photo", args: { kind: "CAMP", id, photoId: id, position: 1 } });
    assert(calls.includes("move_gallery_photo"));
    await assertRejects(() => submit({ tool: "delete_gallery_photo", args: { kind: "CAMP", id, photoId: other } }));
    ctx.resolveFile = () => Promise.resolve({ file: image });
    await assertRejects(() => submit({ tool: "set_rules_file", args }));
    await assertRejects(() => submit({ tool: "add_gallery_photo", args: { ...args, consent: true } }));
  });

  Deno.test(role + " rejects stale data, changed file, cross-account, arbitrary tools and fields", async () => {
    const { ctx, calls, row, submit } = fixture(role);
    const draft = { tool: "delete_course", args: { id } };
    const prepared = await prepareOperation(ctx, draft);
    await assertRejects(() => executeOperation({ ...ctx, verifyClaim: undefined }, prepared, other));
    await assertRejects(() => executeOperation({ ...ctx, verifyClaim: () => Promise.resolve(false) }, prepared, other));
    row.name = "Schimbat";
    await assertRejects(() => executeOperation(ctx, prepared, other));
    const hero = await prepareOperation(ctx, { tool: "set_offer_hero_photo", args: { kind: "COURSE", id, fileId: other } });
    ctx.resolveFile = () => Promise.resolve({ file: new File([image, "x"], image.name, { type: image.type }) });
    await assertRejects(() => executeOperation(ctx, hero, other));
    await assertRejects(() => submit({ tool: "confirm_cash_payment", args: { paymentId: id } }));
    await assertRejects(() => submit({ tool: "delete_course", args: { id, as: "club" } }));
    await assertRejects(() => submit({ tool: "save_camp", args: { ...camp, intent: "update", id, rules: "x".repeat(8001) } }));
    await assertRejects(() => prepareOperation({ ...ctx, role: "ADMIN" } as unknown as OperationContext, draft));
    if (role === "CLUB") await assertRejects(() => prepareOperation({ ...ctx, clubPending: true }, draft));
    row.club_id = crypto.randomUUID();
    await assertRejects(() => submit(draft));
    assertEquals(calls, []);
  });
}

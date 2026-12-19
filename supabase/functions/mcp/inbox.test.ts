import { assert, assertEquals } from "https://deno.land/std@0.177.0/testing/asserts.ts";
import type { ToolContext } from "./context.ts";
import { runTool, toolFor } from "./lib/define.ts";
import { createHandler } from "./server.ts";
import { allTools } from "./tools/index.ts";

const uuid = "e1671a28-c136-4cf2-af42-abbf838df61f";
const inbox = allTools.filter((tool) => tool.requiresInboxAccess);
const find = (name: string) => inbox.find((tool) => tool.name === name)!;

function fixture(role: "COACH" | "CLUB", access: { allowed: boolean; error?: boolean } = { allowed: true }) {
  const calls: unknown[][] = [];
  const journal: unknown[] = [];
  const row = { id: uuid, kind: "review", path: "/coach", created_at: "2026-12-01", read_at: null, event_key: "private", text: "private", device_id: uuid };
  const ctx = {
    role, inboxAllowed: access.allowed, ownedClubId: role === "COACH" ? uuid : null,
    userId: uuid, clientId: "local", now: () => new Date(),
    db: {
      rpc(...args: unknown[]) {
        if (args[0] === "mcp_inbox_authorized") {
          assertEquals(args[1], { p_role: role });
          return { data: access.allowed, error: access.error ? { code: "42501" } : null };
        }
        calls.push(args);
        return { data: args[0] === "list_notifications" ? [row] : 1, error: null };
      },
      from(table: string) {
        assertEquals(table, "mcp_action_log");
        return {
          select: () => ({ eq: () => ({ gte: () => ({ count: 0, error: null }) }) }),
          insert: (entry: unknown) => (journal.push(entry), { error: null }),
        };
      },
    },
  } as unknown as ToolContext;
  async function call(name: string, input = {}) {
    const tool = find(name);
    const result = await runTool(tool, tool.input.parse(input), ctx);
    assert(!result.isError);
    return JSON.parse(result.content[0].text);
  }
  return { calls, journal, ctx, call };
}

for (const role of ["COACH", "CLUB"] as const) {
  Deno.test(`inbox ${role}: site RPCs, minimal output and no notification IDs in journal`, async () => {
    const { call, calls, journal } = fixture(role);
    assertEquals(await call("list_notifications"), {
      notifications: [{ id: uuid, kind: "review", path: "/coach", createdAt: "2026-12-01", readAt: null }],
    });
    await call("list_notifications", { offset: 30, limit: 100 });
    assertEquals(await call("get_notification_unread_count"), { unreadCount: 1 });
    assertEquals(journal.length, 0);
    await call("mark_notification_read", { notificationId: uuid });
    await call("mark_all_notifications_read");
    assertEquals(calls, [
      ["list_notifications", { p_offset: 0, p_limit: 30 }],
      ["list_notifications", { p_offset: 30, p_limit: 100 }],
      ["notification_unread_count"],
      ["mark_notifications_read", { p_id: uuid, p_all: false }],
      ["mark_notifications_read", { p_id: null, p_all: true }],
    ]);
    assertEquals(journal.map((entry) => (entry as { target_id: unknown }).target_id), [null, null]);
  });

  Deno.test(`inbox ${role}: no recipient overrides or acting for another role`, async () => {
    const { ctx, calls } = fixture(role);
    assertEquals(inbox.length, 4);
    for (const tool of inbox) {
      const input = tool.name === "mark_notification_read" ? { notificationId: uuid } : {};
      const schema = toolFor(tool, ctx)!.input;
      assert(schema.safeParse(input).success);
      for (const extra of [{ userId: uuid }, { role: "ADMIN" }, { as: "club" }, { p_all: true }]) {
        assert(!schema.safeParse({ ...input, ...extra }).success);
      }
      assert((await runTool(tool, { ...input, as: "club" }, ctx)).isError);
      assert((await runTool(tool, input, { ...ctx, role: "CLUB", clubPending: true })).isError);
    }
    assertEquals(calls, []);
  });
}

Deno.test("inbox: pagination bounds and separate bulk confirmation", () => {
  for (const bad of [{ offset: -1 }, { limit: 101 }, { limit: 0 }, { offset: 1.5 }]) {
    assert(!find("list_notifications").input.safeParse(bad).success);
  }
  assert(!find("mark_notification_read").input.safeParse({ notificationId: null }).success);
  assertEquals(find("mark_all_notifications_read").kind, "destructive");
});

Deno.test("MCP transport rejects role overrides before writes and validates bulk input", async () => {
  const { ctx, calls } = fixture("COACH");
  const url = "http://127.0.0.1/mcp";
  const serve = createHandler({
    resourceUrl: url, siteUrl: url, authorizationServer: url, tools: allTools,
    clientFor: () => ctx.db, resolve: () => Promise.resolve(ctx),
  });
  const call = (args: object, authenticated = true) => serve(new Request(url, {
    method: "POST",
    headers: {
      ...(authenticated ? { Authorization: "Bearer local" } : {}),
      "Content-Type": "application/json",
      Accept: "application/json, text/event-stream",
      "MCP-Protocol-Version": "2025-06-18",
    },
    body: JSON.stringify({
      jsonrpc: "2.0", id: 1, method: "tools/call",
      params: { name: "mark_all_notifications_read", arguments: args },
    }),
  }));
  assertEquals((await call({}, false)).status, 401);
  for (const args of [{ as: "club" }, { recipient: uuid }, { notificationId: uuid }]) {
    const response = await (await call(args)).text();
    assert(/"isError":true|"error":/.test(response), response);
    assertEquals(calls, []);
  }
  await (await call({})).text();
  assertEquals(calls, [["mark_notifications_read", { p_id: null, p_all: true }]]);
});

Deno.test("existing and new assistants retain ordinary tools, inbox requires explicit approval on each grant", async () => {
  const access = { allowed: false, error: false };
  const existing = fixture("COACH", access);
  const recent = fixture("COACH", { allowed: false });
  const url = "http://127.0.0.1/mcp";
  const serve = createHandler({
    resourceUrl: url, siteUrl: url, authorizationServer: url, tools: allTools,
    clientFor: (token) => (token === "old" ? existing : recent).ctx.db,
    resolve: () => Promise.resolve(existing.ctx),
  });
  async function send(token: string, name?: string) {
    const response = await serve(new Request(url, {
      method: "POST",
      headers: {
        Authorization: "Bearer " + token,
        "Content-Type": "application/json",
        Accept: "application/json, text/event-stream",
        "MCP-Protocol-Version": "2025-06-18",
      },
      body: JSON.stringify({
        jsonrpc: "2.0", id: 2, method: name ? "tools/call" : "tools/list",
        params: name ? { name, arguments: {} } : {},
      }),
    }));
    const body = await response.text();
    const json = body.startsWith("{") ? body : body.split("\n").filter((line) => line.startsWith("data:"))
      .map((line) => line.slice(5)).join("");
    return JSON.parse(json);
  }
  async function visible(token: string) {
    const names = (await send(token)).result.tools.map((tool: { name: string }) => tool.name);
    assert(names.includes("get_my_account") && names.includes("list_courses"));
    return inbox.filter((tool) => names.includes(tool.name)).length;
  }
  assertEquals(await visible("old"), 0);
  assertEquals(await visible("new"), 0);
  access.allowed = true;
  assertEquals(await visible("old"), 4);
  assertEquals(await visible("new"), 0);
  assert(!(await send("old", "list_notifications")).result.isError);
  access.error = true;
  assertEquals(await visible("old"), 0);
  access.error = false;
  access.allowed = false;
  for (const token of ["old", "new"]) {
    for (const tool of inbox) {
      const result = await send(token, tool.name);
      assert(result.error || result.result.isError);
    }
  }
  assertEquals(existing.calls, [["list_notifications", { p_offset: 0, p_limit: 30 }]]);
  assertEquals(recent.calls, []);
  assertEquals(existing.journal, []);
});

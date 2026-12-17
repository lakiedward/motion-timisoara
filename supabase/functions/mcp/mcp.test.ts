import { assert, assertEquals, assertMatch, assertRejects, assertThrows } from "https://deno.land/std@0.177.0/testing/asserts.ts";
import type { SupabaseClient } from "npm:@supabase/supabase-js@2.108.2";
import { z } from "npm:zod@4.3.6";
import {
  type AuthFailure,
  type Caller,
  type ClubRejection,
  resolveCaller,
  revokeOwnGrant,
  ROLE_REFUSED,
  type ToolContext,
} from "./context.ts";
import {
  AS_CLUB_ONLY,
  AS_COACH_ONLY,
  AS_NOT_OWNER,
  CLUB_TOOL_FOR_COACH,
  COACH_TOOL_FOR_CLUB,
  CLUB_PENDING,
  clubRejectionMessage,
  defineTool,
  runTool,
  type ToolDef,
} from "./lib/define.ts";
import { paymentTools } from "./tools/payments.ts";
import { fromDb, NOT_FOUND, ToolError } from "./lib/errors.ts";
import {
  checkImageUrl,
  directDriveUrl,
  downloadImage,
  isPrivateAddress,
  pinnedTransport,
  readHttpResponse,
  type Resolver,
  type Transport,
  sniffImage,
  writeColumnImage,
} from "./lib/hero.ts";
import { sessionsAvailable } from "./tools/sessions.ts";
import { accountTools, FREE_ACCOUNT } from "./tools/account.ts";
import { LOCATION_IN_USE, locationTools } from "./tools/locations.ts";
import { CAPTION_MAX, cleanCaption, GALLERY_MAX, photoTools, placeTarget, reorder } from "./tools/photos.ts";
import { checkUpdatedAges } from "./tools/shared.ts";
import { targetIdOf, WRITE_LIMIT } from "./lib/journal.ts";
import { createHandler, protectedResourceMetadata } from "./server.ts";
import { allTools } from "./tools/index.ts";
import { CLUB_RESUBMITTED, RESUBMIT_ALREADY, RESUBMIT_APPROVED, RESUBMIT_FAILED, resubmitError } from "./tools/club.ts";
import { overlappingAges, singlePriceOf, slugFromTitle } from "./tools/camps.ts";

const RESOURCE = "http://127.0.0.1:54321/functions/v1/mcp";
const COACH: Caller = {
  userId: "11111111-1111-4111-8111-111111111111",
  clientId: "client-test",
  role: "COACH",
  clubId: null,
  name: "Antrenor Test",
  email: "antrenor@example.test",
};

type Logged = Record<string, unknown>;

function fakeDb(recentWrites: number, logged: Logged[]): SupabaseClient {
  const query = {
    select: () => query,
    eq: () => query,
    gte: () => Promise.resolve({ count: recentWrites, error: null }),
    insert: (row: Logged) => {
      logged.push(row);
      return Promise.resolve({ error: null });
    },
  };
  return { from: () => query } as unknown as SupabaseClient;
}

function context(role: Caller["role"], recentWrites = 0, logged: Logged[] = []): ToolContext {
  return {
    ...COACH,
    role,
    clubId: role === "CLUB" ? "22222222-2222-4222-8222-222222222222" : null,
    db: fakeDb(recentWrites, logged),
    siteUrl: "https://motionromania.ro",
    now: () => new Date("2026-12-09T10:00:00Z"),
    invoke: () => Promise.resolve({}),
  };
}

function handler(resolve: (token: string) => Caller | AuthFailure, tools: ToolDef[] = allTools as ToolDef[]) {
  return createHandler({
    resourceUrl: RESOURCE,
    authorizationServer: "http://127.0.0.1:54321/auth/v1",
    siteUrl: "https://motionromania.ro",
    tools,
    clientFor: () => fakeDb(0, []),
    resolve: (_db, token) => Promise.resolve(resolve(token)),
  });
}

function rpc(body: unknown, token = "token"): Request {
  return new Request(RESOURCE, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
      Accept: "application/json, text/event-stream",
      "MCP-Protocol-Version": "2025-06-18",
    },
    body: JSON.stringify(body),
  });
}

async function rpcResult(response: Response): Promise<Record<string, unknown>> {
  const text = await response.text();
  const data = text.trim().startsWith("{")
    ? text
    : text.split("\n").filter((line) => line.startsWith("data:")).map((line) => line.slice(5)).join("");
  return JSON.parse(data);
}

const echo = defineTool({
  name: "echo_write",
  title: "Echo",
  description: "test",
  input: z.object({ id: z.string() }),
  kind: "write",
  roles: ["COACH"],
  run: (args) => Promise.resolve({ id: args.id }),
});

Deno.test("metadata document points clients at the Supabase authorization server", async () => {
  const response = await handler(() => COACH)(
    new Request(`${RESOURCE}/.well-known/oauth-protected-resource`),
  );
  assertEquals(response.status, 200);
  const body = await response.json();
  assertEquals(body.resource, RESOURCE);
  assertEquals(body.authorization_servers, ["http://127.0.0.1:54321/auth/v1"]);
  assertEquals(body.resource_documentation, "https://motionromania.ro/ajutor/asistent-ai");
  assertEquals(
    protectedResourceMetadata({ resourceUrl: RESOURCE, authorizationServer: "a", siteUrl: "https://x.ro/", tools: [] })
      .resource_documentation,
    "https://x.ro/ajutor/asistent-ai",
  );
});

Deno.test("a request without a token gets a 401 challenge without an error code", async () => {
  const response = await handler(() => COACH)(new Request(RESOURCE, { method: "POST", body: "{}" }));
  assertEquals(response.status, 401);
  const challenge = response.headers.get("WWW-Authenticate") ?? "";
  assertMatch(challenge, /resource_metadata="http:\/\/127\.0\.0\.1:54321\/functions\/v1\/mcp\/\.well-known/);
  assert(!challenge.includes("error="));
  await response.body?.cancel();
});

Deno.test("an invalid token gets 401 invalid_token", async () => {
  const response = await handler(() => ({ status: 401, error: "invalid_token", description: "x" }))(
    rpc({ jsonrpc: "2.0", id: 1, method: "tools/list" }),
  );
  assertEquals(response.status, 401);
  assertMatch(response.headers.get("WWW-Authenticate") ?? "", /error="invalid_token"/);
  await response.body?.cancel();
});

Deno.test("a parent account is refused with 403 and a Romanian message", async () => {
  const response = await handler(() => ({ status: 403, error: "access_denied", description: ROLE_REFUSED }))(
    rpc({ jsonrpc: "2.0", id: 1, method: "tools/list" }),
  );
  assertEquals(response.status, 403);
  const body = await response.json();
  assertEquals(body.error, "access_denied");
  assertEquals(body.error_description, ROLE_REFUSED);
  assert(!(response.headers.get("WWW-Authenticate") ?? "").includes("error="));
});

function authDb(
  options: {
    sessionAlive: boolean;
    role?: string;
    enabled?: boolean;
    clientId?: string;
    ownClub?: string;
    clubApprovedAt?: string | null;
    rejection?: { name?: string; rejected_at: string; rejection_kind: string; rejection_reason: string };
  },
) {
  const sub = COACH.userId;
  return {
    auth: {
      getClaims: () =>
        Promise.resolve({ data: { claims: { sub, client_id: options.clientId ?? "client-test" } }, error: null }),
      getUser: () =>
        Promise.resolve(
          options.sessionAlive
            ? { data: { user: { id: sub } }, error: null }
            : { data: { user: null }, error: { message: "session_not_found" } },
        ),
    },
    rpc: (name: string) =>
      Promise.resolve(
        name === "my_profile"
          ? {
            data: [{ id: sub, role: options.role ?? "COACH", enabled: options.enabled ?? true, name: "A", email: "a@b.c" }],
            error: null,
          }
          : name === "my_club" && options.ownClub
          ? {
            data: [{
              id: options.ownClub,
              approved_at: options.clubApprovedAt === undefined ? "2026-12-01T00:00:00Z" : options.clubApprovedAt,
              ...options.rejection,
            }],
            error: null,
          }
          : { data: [], error: null },
      ),
  } as unknown as SupabaseClient;
}

Deno.test("a revoked or signed-out session is refused even with a valid signature", async () => {
  const live = await resolveCaller(authDb({ sessionAlive: true }), "t");
  assertEquals("status" in live, false);
  const revoked = await resolveCaller(authDb({ sessionAlive: false }), "t");
  assertEquals((revoked as AuthFailure).status, 401);
  const app = await resolveCaller(authDb({ sessionAlive: true, clientId: "" }), "t");
  assertEquals((app as AuthFailure).status, 401);
  const disabled = await resolveCaller(authDb({ sessionAlive: true, enabled: false }), "t");
  assertEquals((disabled as AuthFailure).status, 403);
  const parent = await resolveCaller(authDb({ sessionAlive: true, role: "PARENT" }), "t", () => Promise.resolve());
  assertEquals((parent as AuthFailure).error, "access_denied");
});

Deno.test("a parent's grant is revoked when refused; coach and disabled grants stay", async () => {
  const dropped: string[] = [];
  const drop = (token: string, clientId: string) => {
    dropped.push(`${token}:${clientId}`);
    return Promise.resolve();
  };
  for (const role of ["PARENT", "ADMIN"]) {
    const refused = await resolveCaller(authDb({ sessionAlive: true, role }), "t", drop);
    assertEquals((refused as AuthFailure).status, 403);
    assertEquals((refused as AuthFailure).description, ROLE_REFUSED);
  }
  assertEquals(dropped, ["t:client-test", "t:client-test"]);
  await resolveCaller(authDb({ sessionAlive: true }), "t", drop);
  await resolveCaller(authDb({ sessionAlive: true, enabled: false }), "t", drop);
  await resolveCaller(authDb({ sessionAlive: false, role: "PARENT" }), "t", drop);
  assertEquals(dropped.length, 2);
  const failing = await resolveCaller(
    authDb({ sessionAlive: true, role: "PARENT" }),
    "t",
    () => Promise.reject(new Error("boom")),
  );
  assertEquals((failing as AuthFailure).status, 403);
});

Deno.test("grant revoke checks the answer, retries temporary errors once and logs failures", async () => {
  const scripted = (...answers: (number | "network")[]) => {
    const calls: { url: string; method?: string; auth?: string }[] = [];
    const send = ((url: string, init?: RequestInit) => {
      const headers = (init?.headers ?? {}) as Record<string, string>;
      calls.push({ url, method: init?.method, auth: headers.Authorization });
      const next = answers.shift() ?? 500;
      if (next === "network") return Promise.reject(new TypeError("connection reset"));
      return Promise.resolve(new Response(null, { status: next }));
    }) as typeof fetch;
    return { calls, target: { baseUrl: "https://db.test", anonKey: "anon", send } };
  };
  const logged: string[] = [];
  const original = console.error;
  console.error = (line: string) => logged.push(line);
  try {
    const ok = scripted(204);
    assertEquals(await revokeOwnGrant("tok", "client a", ok.target), "revoked");
    assertEquals(ok.calls.length, 1);
    assertEquals(ok.calls[0].method, "DELETE");
    assertEquals(ok.calls[0].auth, "Bearer tok");
    assertEquals(ok.calls[0].url, "https://db.test/auth/v1/user/oauth/grants?client_id=client%20a");

    assertEquals(await revokeOwnGrant("tok", "c", scripted(404).target), "revoked");

    const flaky = scripted(503, 204);
    assertEquals(await revokeOwnGrant("tok", "c", flaky.target), "revoked");
    assertEquals(flaky.calls.length, 2);

    const dropped = scripted("network", 204);
    assertEquals(await revokeOwnGrant("tok", "c", dropped.target), "revoked");
    assertEquals(logged.length, 0);

    const down = scripted(503, 503);
    assertEquals(await revokeOwnGrant("tok", "c", down.target), "failed");
    assertEquals(down.calls.length, 2);

    const offline = scripted("network", "network");
    assertEquals(await revokeOwnGrant("tok", "c", offline.target), "failed");

    const refused = scripted(401);
    assertEquals(await revokeOwnGrant("tok", "c", refused.target), "failed");
    assertEquals(refused.calls.length, 1);

    assertEquals(logged.length, 3);
    assertMatch(logged[0], /"event":"mcp_grant_revoke_failed".*"reason":"http_503"/);
    assertMatch(logged[1], /"reason":"TypeError"/);
    assertMatch(logged[2], /"reason":"http_401"/);
    assert(logged.every((line) => !line.includes("tok")));
  } finally {
    console.error = original;
  }
});

Deno.test("CORS preflight is answered without auth", async () => {
  const response = await handler(() => COACH)(new Request(RESOURCE, { method: "OPTIONS" }));
  assertEquals(response.status, 204);
  assertMatch(response.headers.get("Access-Control-Allow-Headers") ?? "", /mcp-protocol-version/);
});

Deno.test("tools/list shows only the tools for the caller's role, with hints", async () => {
  const listFor = async (caller: Caller) => {
    const response = await handler(() => caller)(rpc({ jsonrpc: "2.0", id: 1, method: "tools/list", params: {} }));
    assertEquals(response.status, 200);
    const result = (await rpcResult(response)).result as { tools: { name: string; annotations: Logged }[] };
    return result.tools;
  };
  const coach = await listFor(COACH);
  const club = await listFor({ ...COACH, role: "CLUB", clubId: "c" });
  const coachNames = coach.map((tool) => tool.name);
  const clubNames = club.map((tool) => tool.name);
  assert(coachNames.includes("respond_camp_invitation"));
  assert(!coachNames.includes("remove_club_coach"));
  assert(clubNames.includes("remove_club_coach"));
  assert(!clubNames.includes("respond_camp_invitation"));
  const deleteCourse = coach.find((tool) => tool.name === "delete_course");
  assertEquals(deleteCourse?.annotations.destructiveHint, true);
  const listCourses = coach.find((tool) => tool.name === "list_courses");
  assertEquals(listCourses?.annotations.readOnlyHint, true);
});

Deno.test("every tool has a snake_case name, a role and a description", () => {
  const names = new Set<string>();
  for (const tool of allTools as ToolDef[]) {
    assertMatch(tool.name, /^[a-z][a-z0-9_]{2,63}$/);
    assert(!names.has(tool.name), `duplicate tool ${tool.name}`);
    names.add(tool.name);
    assert(tool.roles.length > 0, tool.name);
    assert(tool.description.length >= 20, tool.name);
    if (tool.name.startsWith("delete_") || tool.name.startsWith("remove_")) {
      assertEquals(tool.kind, "destructive", tool.name);
    }
  }
});

Deno.test("a write is journaled and the target id is recorded", async () => {
  const logged: Logged[] = [];
  const id = "33333333-3333-4333-8333-333333333333";
  const result = await runTool(echo as ToolDef, { id }, context("COACH", 0, logged));
  assertEquals(result.isError, undefined);
  assertEquals(logged.length, 1);
  assertEquals(logged[0].tool, "echo_write");
  assertEquals(logged[0].target_id, id);
  assertEquals(logged[0].ok, true);
});

Deno.test("writes stop at the rate limit and the refusal is not journaled", async () => {
  const logged: Logged[] = [];
  const result = await runTool(echo as ToolDef, { id: "x" }, context("COACH", WRITE_LIMIT, logged));
  assertEquals(result.isError, true);
  assertEquals(JSON.parse(result.content[0].text).code, "RATE_LIMITED");
  assertEquals(logged.length, 0);
});

Deno.test("a tool for another role is refused", async () => {
  const result = await runTool(echo as ToolDef, { id: "x" }, context("CLUB"));
  assertEquals(result.isError, true);
  assertEquals(JSON.parse(result.content[0].text).code, "ROLE");
});

Deno.test("unexpected errors are hidden behind a generic Romanian message", async () => {
  const logged: Logged[] = [];
  const failing = { ...echo, run: () => Promise.reject(new Error("secret internals")) } as ToolDef;
  const result = await runTool(failing, { id: "x" }, context("COACH", 0, logged));
  const body = JSON.parse(result.content[0].text);
  assertEquals(body.code, "INTERNAL");
  assert(!body.error.includes("secret"));
  assertEquals(logged[0].ok, false);
});

Deno.test("targetIdOf only accepts UUIDs", () => {
  const id = "44444444-4444-4444-8444-444444444444";
  assertEquals(targetIdOf({ courseId: id }, null), id);
  assertEquals(targetIdOf({ id: "not-a-uuid" }, null), null);
  assertEquals(targetIdOf({}, { id }), id);
});

Deno.test("database errors become Romanian messages", () => {
  assertEquals(fromDb({ code: "PGRST116" }).message, NOT_FOUND);
  assertEquals(fromDb({ code: "23503" }).code, "HAS_HISTORY");
  assertEquals(fromDb({ code: "23505" }).code, "DUPLICATE");
  const pending = fromDb({
    code: "42501",
    message: "Clubul așteaptă aprobarea unui administrator.",
    hint: "club_pending_approval",
  });
  assertEquals(pending.message, "Clubul așteaptă aprobarea unui administrator.");
  assertEquals(pending.code, "CLUB_PENDING_APPROVAL");
  const english = fromDb({ code: "42501", message: "permission denied for table courses" });
  assertEquals(english.message, NOT_FOUND);
  assert(fromDb({ code: "P0001", message: "COACH_LIMIT_REACHED" }) instanceof ToolError);
  for (const message of ["COACH_LIMIT_REACHED", "SUBSCRIPTION_INACTIVE"]) {
    assert(!/abonament|pachet|plan/i.test(fromDb({ code: "P0001", message }).message));
  }
});

Deno.test("get_my_account describes a free account without subscription data", async () => {
  const tool = accountTools.find((t) => t.name === "get_my_account")!;
  for (const role of ["COACH", "CLUB"] as const) {
    const tables: string[] = [];
    const query = {
      select: () => query,
      eq: () => query,
      maybeSingle: () =>
        Promise.resolve({ data: { id: "22222222-2222-4222-8222-222222222222", name: "Club", city: "Timișoara", stripe_onboarding_complete: true }, error: null }),
    };
    const ctx = { ...context(role), db: { from: (t: string) => (tables.push(t), query) } } as unknown as ToolContext;
    const result = await tool.run({} as never, ctx) as Logged;
    assertEquals(tables, [role === "CLUB" ? "clubs" : "coach_profiles"]);
    assertEquals(result.account, FREE_ACCOUNT);
    assertEquals((result.onlinePayments as Logged).ready, true);
    const text = JSON.stringify({ ...result, account: null });
    assert(!/subscription|abonament/i.test(text), text);
  }
  assert(!/abonament/i.test(tool.description));
});

const OWNED_CLUB = "55555555-5555-4555-8555-555555555555";
const OWNER: Caller = { ...COACH, ownedClubId: OWNED_CLUB };

function ownerContext(logged: Logged[] = []): ToolContext {
  return { ...context("COACH", 0, logged), ownedClubId: OWNED_CLUB };
}

const seenBy = (roles: ("COACH" | "CLUB")[]) => {
  const seen: { role: string; clubId: string | null; args: Logged }[] = [];
  const tool = defineTool({
    name: "probe",
    title: "Probe",
    description: "test",
    input: z.object({}),
    kind: "read",
    roles,
    run: (args, ctx) => {
      seen.push({ role: ctx.role, clubId: ctx.clubId, args: args as Logged });
      return Promise.resolve({ ok: true });
    },
  }) as unknown as ToolDef;
  return { tool, seen };
};

const errorOf = (result: { content: { text: string }[] }) => JSON.parse(result.content[0].text) as Logged;

Deno.test("my_club gives a CLUB its club and a COACH the club he owns", async () => {
  const owner = await resolveCaller(authDb({ sessionAlive: true, ownClub: OWNED_CLUB }), "t") as Caller;
  assertEquals([owner.role, owner.clubId, owner.ownedClubId], ["COACH", null, OWNED_CLUB]);
  const coach = await resolveCaller(authDb({ sessionAlive: true }), "t") as Caller;
  assertEquals([coach.clubId, coach.ownedClubId], [null, null]);
  const club = await resolveCaller(authDb({ sessionAlive: true, role: "CLUB", ownClub: OWNED_CLUB }), "t") as Caller;
  assertEquals([club.role, club.clubId, club.ownedClubId], ["CLUB", OWNED_CLUB, null]);
});

Deno.test("a coach who owns a club acts as coach by default and as the club with as: club", async () => {
  const both = seenBy(["COACH", "CLUB"]);
  await runTool(both.tool, {}, ownerContext());
  await runTool(both.tool, { as: "coach" }, ownerContext());
  await runTool(both.tool, { as: "club" }, ownerContext());
  assertEquals(both.seen, [
    { role: "COACH", clubId: null, args: {} },
    { role: "COACH", clubId: null, args: {} },
    { role: "CLUB", clubId: OWNED_CLUB, args: {} },
  ]);

  const clubOnly = seenBy(["CLUB"]);
  const missing = await runTool(clubOnly.tool, {}, ownerContext());
  assertEquals(errorOf(missing), { error: AS_CLUB_ONLY, code: "ROLE" });
  await runTool(clubOnly.tool, { as: "club" }, ownerContext());
  assertEquals(clubOnly.seen, [{ role: "CLUB", clubId: OWNED_CLUB, args: {} }]);

  const coachOnly = seenBy(["COACH"]);
  const asClub = await runTool(coachOnly.tool, { as: "club" }, ownerContext());
  assertEquals(errorOf(asClub), { error: AS_COACH_ONLY, code: "ROLE" });
  assertEquals(coachOnly.seen.length, 0);
});

Deno.test("as: club is refused for coaches without a club, and a club account cannot act as coach", async () => {
  const both = seenBy(["COACH", "CLUB"]);
  assertEquals(errorOf(await runTool(both.tool, { as: "club" }, context("COACH"))), { error: AS_NOT_OWNER, code: "INVALID" });
  assertEquals(errorOf(await runTool(both.tool, { as: "coach" }, context("CLUB"))).code, "INVALID");
  assertEquals(errorOf(await runTool(both.tool, { as: "admin" }, ownerContext())).code, "INVALID");
  await runTool(both.tool, { as: "club" }, context("CLUB"));
  assertEquals(both.seen, [{ role: "CLUB", clubId: "22222222-2222-4222-8222-222222222222", args: {} }]);
});

Deno.test("tools/list gives a club owner's coach account the club tools with as", async () => {
  type Listed = { name: string; inputSchema: { properties?: Record<string, Logged>; required?: string[] } };
  const listFor = async (caller: Caller) => {
    const response = await handler(() => caller)(rpc({ jsonrpc: "2.0", id: 1, method: "tools/list", params: {} }));
    return ((await rpcResult(response)).result as { tools: Listed[] }).tools;
  };
  const owner = await listFor(OWNER);
  const coach = await listFor(COACH);
  const club = await listFor({ ...COACH, role: "CLUB", clubId: OWNED_CLUB });
  const find = (tools: Listed[], name: string) => tools.find((t) => t.name === name);

  const listCourses = find(owner, "list_courses")!;
  assert(listCourses.inputSchema.properties?.as, "list_courses takes as");
  assert(!listCourses.inputSchema.required?.includes("as"));
  const removeCoach = find(owner, "remove_club_coach")!;
  assert(removeCoach.inputSchema.required?.includes("as"), "club-only tools need as: club");
  const coachProfile = find(owner, "update_coach_profile")!;
  assert(!coachProfile.inputSchema.properties?.as, "coach-only tools have no as");
  assert(find(owner, "respond_camp_invitation"));

  for (const tools of [coach, club]) {
    assert(tools.every((t) => !t.inputSchema.properties?.as), "plain coach and club accounts see no as");
  }
  assert(!find(coach, "remove_club_coach"));
  assertEquals(owner.length, new Set([...coach, ...club].map((t) => t.name)).size);
});

Deno.test("through the MCP server, as is refused for accounts that cannot use it, never ignored", async () => {
  const club: Caller = { ...COACH, role: "CLUB", clubId: OWNED_CLUB };
  const call = async (caller: Caller, args: Logged, roles: ("COACH" | "CLUB")[] = ["COACH", "CLUB"]) => {
    const probe = seenBy(roles);
    const response = await handler(() => caller, [probe.tool])(
      rpc({ jsonrpc: "2.0", id: 7, method: "tools/call", params: { name: "probe", arguments: args } }),
    );
    assertEquals(response.status, 200);
    const result = (await rpcResult(response)).result as { content: { text: string }[]; isError?: boolean };
    return { body: JSON.parse(result.content[0].text) as Logged, isError: result.isError, seen: probe.seen };
  };

  const stranger = await call(COACH, { as: "club" });
  assertEquals([stranger.isError, stranger.body.error, stranger.seen.length], [true, AS_NOT_OWNER, 0]);
  const clubAsCoach = await call(club, { as: "coach" });
  assertEquals([clubAsCoach.isError, clubAsCoach.body.code, clubAsCoach.seen.length], [true, "INVALID", 0]);

  const clubAsClub = await call(club, { as: "club" });
  assertEquals(clubAsClub.seen, [{ role: "CLUB", clubId: OWNED_CLUB, args: {} }]);
  const ownerAsClub = await call(OWNER, { as: "club" });
  assertEquals(ownerAsClub.seen, [{ role: "CLUB", clubId: OWNED_CLUB, args: {} }]);
  const ownerDefault = await call(OWNER, {});
  assertEquals(ownerDefault.seen, [{ role: "COACH", clubId: null, args: {} }]);
  const coachPlain = await call(COACH, {});
  assertEquals(coachPlain.seen, [{ role: "COACH", clubId: null, args: {} }]);

  // A coach-only tool has no `as` in its schema even for a club owner: as: "club" is refused, not dropped.
  const ownerCoachOnly = await call(OWNER, { as: "club" }, ["COACH"]);
  assertEquals([ownerCoachOnly.isError, ownerCoachOnly.body.error, ownerCoachOnly.seen.length], [true, AS_COACH_ONLY, 0]);
  const ownerCoachOnlyDefault = await call(OWNER, {}, ["COACH"]);
  assertEquals(ownerCoachOnlyDefault.seen, [{ role: "COACH", clubId: null, args: {} }]);
  const ownerCoachOnlyAsCoach = await call(OWNER, { as: "coach" }, ["COACH"]);
  assertEquals(ownerCoachOnlyAsCoach.seen, [{ role: "COACH", clubId: null, args: {} }]);
});

Deno.test("a club owner's as: club on the real coach-only tools never reaches them", async () => {
  const coachOnly = (allTools as ToolDef[]).filter((tool) => tool.roles.length === 1 && tool.roles[0] === "COACH");
  assert(coachOnly.length >= 6, "coach-only tools");
  for (const tool of coachOnly) {
    const response = await handler(() => OWNER)(
      rpc({ jsonrpc: "2.0", id: 9, method: "tools/call", params: { name: tool.name, arguments: { as: "club" } } }),
    );
    const result = (await rpcResult(response)).result as { content: { text: string }[]; isError?: boolean };
    assertEquals(result.isError, true, tool.name);
    assertEquals(JSON.parse(result.content[0].text), { error: AS_COACH_ONLY, code: "ROLE" }, tool.name);
  }
});

Deno.test("only a club owner's coach account is told about as in the server instructions", async () => {
  const instructionsFor = async (caller: Caller) => {
    const response = await handler(() => caller)(rpc({
      jsonrpc: "2.0",
      id: 1,
      method: "initialize",
      params: { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "test", version: "1" } },
    }));
    return ((await rpcResult(response)).result as { instructions: string }).instructions;
  };
  assertMatch(await instructionsFor(OWNER), /as: "club"/);
  assert(!/as:/.test(await instructionsFor(COACH)));
  assert(!/as:/.test(await instructionsFor({ ...COACH, role: "CLUB", clubId: OWNED_CLUB })));
});

Deno.test("my_club's approved_at marks a pending club for CLUB accounts and coach owners", async () => {
  const pendingClub = await resolveCaller(
    authDb({ sessionAlive: true, role: "CLUB", ownClub: OWNED_CLUB, clubApprovedAt: null }),
    "t",
  ) as Caller;
  assertEquals(pendingClub.clubPending, true);
  const pendingOwner = await resolveCaller(authDb({ sessionAlive: true, ownClub: OWNED_CLUB, clubApprovedAt: null }), "t") as Caller;
  assertEquals([pendingOwner.ownedClubId, pendingOwner.clubPending], [OWNED_CLUB, true]);
  const approved = await resolveCaller(authDb({ sessionAlive: true, role: "CLUB", ownClub: OWNED_CLUB }), "t") as Caller;
  assertEquals(approved.clubPending, false);
  const noClub = await resolveCaller(authDb({ sessionAlive: true }), "t") as Caller;
  assertEquals(noClub.clubPending, false);
});

Deno.test("a pending club gets only the profile and image tools, like the site's approval gate", async () => {
  const named = (name: string) => {
    const seen: string[] = [];
    const tool = defineTool({
      name,
      title: name,
      description: "test",
      input: z.object({}),
      kind: "write",
      roles: ["COACH", "CLUB"],
      run: (_args, ctx) => (seen.push(ctx.role), Promise.resolve({ ok: true })),
    }) as unknown as ToolDef;
    return { tool, seen };
  };
  const pendingClub = { ...context("CLUB"), clubPending: true };
  const pendingOwner = { ...ownerContext(), clubPending: true };

  for (const name of ["list_courses", "create_course", "create_club_invitation_code", "list_cash_payments", "list_photos"]) {
    const probe = named(name);
    assertEquals(errorOf(await runTool(probe.tool, {}, pendingClub)), { error: CLUB_PENDING, code: "CLUB_PENDING_APPROVAL" }, name);
    assertEquals(errorOf(await runTool(probe.tool, { as: "club" }, pendingOwner)).code, "CLUB_PENDING_APPROVAL", name);
    await runTool(probe.tool, {}, pendingOwner);
    await runTool(probe.tool, {}, context("CLUB"));
    assertEquals(probe.seen, ["COACH", "CLUB"], `${name}: coach side and approved clubs stay open`);
  }
  for (const name of ["get_my_account", "update_club_profile", "set_club_image_from_url", "clear_club_image"]) {
    const probe = named(name);
    await runTool(probe.tool, {}, pendingClub);
    await runTool(probe.tool, { as: "club" }, pendingOwner);
    assertEquals(probe.seen, ["CLUB", "CLUB"], name);
  }
  const upload = named("create_photo_upload_link");
  await runTool(upload.tool, { place: "club_logo" }, pendingClub);
  await runTool(upload.tool, { place: "club_hero", as: "club" }, pendingOwner);
  assertEquals(upload.seen, ["CLUB", "CLUB"]);
  assertEquals(errorOf(await runTool(upload.tool, { place: "course_gallery" }, pendingClub)).code, "CLUB_PENDING_APPROVAL");
});

Deno.test("through the MCP server a pending club is refused with the approval message", async () => {
  const response = await handler(() => ({ ...COACH, role: "CLUB", clubId: OWNED_CLUB, clubPending: true }))(
    rpc({ jsonrpc: "2.0", id: 3, method: "tools/call", params: { name: "list_courses", arguments: {} } }),
  );
  const result = (await rpcResult(response)).result as { content: { text: string }[]; isError?: boolean };
  assertEquals(result.isError, true);
  assertEquals(JSON.parse(result.content[0].text), { error: CLUB_PENDING, code: "CLUB_PENDING_APPROVAL" });
  assertMatch(CLUB_PENDING, /așteaptă aprobarea/);

  const account = accountTools.find((t) => t.name === "get_my_account")! as unknown as ToolDef;
  const query = {
    select: () => query,
    eq: () => query,
    maybeSingle: () => Promise.resolve({ data: { name: "Club Nou", city: "Arad", stripe_onboarding_complete: false }, error: null }),
  };
  const ctx = { ...context("CLUB"), clubPending: true, db: { from: () => query } } as unknown as ToolContext;
  const club = JSON.parse((await runTool(account, {}, ctx)).content[0].text).club as Logged;
  assertEquals([club.approved, club.pendingApproval], [false, CLUB_PENDING]);
});

const REJECTED: ClubRejection = {
  kind: "REJECTED",
  reason: "Datele firmei nu se potrivesc cu ANAF.",
  rejectedAt: "2026-12-15T22:30:00Z",
  clubName: "Club Nou",
};
const WITHDRAWN: ClubRejection = {
  kind: "WITHDRAWN",
  reason: "Reclamații repetate de la părinți",
  rejectedAt: "2026-12-10T09:00:00Z",
  clubName: "Club Nou",
};
const shown = ({ clubName: _, ...rest }: ClubRejection) => rest;

Deno.test("my_club's rejection columns give the owner the reason, kind and date", async () => {
  const rejected = await resolveCaller(
    authDb({
      sessionAlive: true,
      role: "CLUB",
      ownClub: OWNED_CLUB,
      clubApprovedAt: null,
      rejection: { name: "Club Nou", rejected_at: REJECTED.rejectedAt!, rejection_kind: "REJECTED", rejection_reason: REJECTED.reason },
    }),
    "t",
  ) as Caller;
  assertEquals([rejected.clubPending, rejected.clubRejection], [true, REJECTED]);
  const withdrawnOwner = await resolveCaller(
    authDb({
      sessionAlive: true,
      ownClub: OWNED_CLUB,
      clubApprovedAt: null,
      rejection: { name: "Club Nou", rejected_at: WITHDRAWN.rejectedAt!, rejection_kind: "WITHDRAWN", rejection_reason: WITHDRAWN.reason },
    }),
    "t",
  ) as Caller;
  assertEquals([withdrawnOwner.ownedClubId, withdrawnOwner.clubRejection], [OWNED_CLUB, WITHDRAWN]);
  const pending = await resolveCaller(authDb({ sessionAlive: true, role: "CLUB", ownClub: OWNED_CLUB, clubApprovedAt: null }), "t") as Caller;
  assertEquals([pending.clubPending, pending.clubRejection], [true, null]);
  const approved = await resolveCaller(authDb({ sessionAlive: true, role: "CLUB", ownClub: OWNED_CLUB }), "t") as Caller;
  assertEquals(approved.clubRejection, null);
});

Deno.test("the rejection message matches the site banner: club, date in Romania, reason, next step", () => {
  assertEquals(
    clubRejectionMessage(REJECTED),
    "Un administrator Motion a respins clubul Club Nou pe 16.12.2026.\nMotiv: Datele firmei nu se potrivesc cu ANAF.\nCorectează datele din profilul clubului, apoi retrimite clubul la verificare.\nPână la aprobare poți schimba doar profilul clubului, logoul și coperta.",
  );
  assertEquals(
    clubRejectionMessage(WITHDRAWN),
    "Un administrator Motion a retras aprobarea clubului Club Nou pe 10.12.2026. Clubul nu mai apare pe site și nu primește înscrieri noi; înscrierile existente rămân.\nMotiv: Reclamații repetate de la părinți\nCorectează datele din profilul clubului, apoi retrimite clubul la verificare.\nPână la aprobare poți schimba doar profilul clubului, logoul și coperta.",
  );
  assertMatch(
    clubRejectionMessage({ ...REJECTED, rejectedAt: null, clubName: "" }),
    /^Un administrator Motion a respins clubul\.\nMotiv: /,
  );
  assertMatch(clubRejectionMessage({ ...REJECTED, rejectedAt: "nu e dată" }), /^Un administrator Motion a respins clubul Club Nou\.\n/,
  );
});

Deno.test("a rejected or withdrawn club is refused with its reason, also for an owner acting as club", async () => {
  const probe = defineTool({
    name: "list_courses",
    title: "probe",
    description: "test",
    input: z.object({}),
    kind: "read",
    roles: ["COACH", "CLUB"],
    run: () => Promise.resolve({ ok: true }),
  }) as unknown as ToolDef;
  const rejectedClub = { ...context("CLUB"), clubPending: true, clubRejection: REJECTED };
  assertEquals(errorOf(await runTool(probe, {}, rejectedClub)), { error: clubRejectionMessage(REJECTED), code: "CLUB_REJECTED" });
  const withdrawnOwner = { ...ownerContext(), clubPending: true, clubRejection: WITHDRAWN };
  assertEquals(errorOf(await runTool(probe, { as: "club" }, withdrawnOwner)), {
    error: clubRejectionMessage(WITHDRAWN),
    code: "CLUB_APPROVAL_WITHDRAWN",
  });
  assertEquals(JSON.parse((await runTool(probe, {}, withdrawnOwner)).content[0].text), { ok: true });
});

Deno.test("through the MCP server an owner acting as a pending or rejected club gets the same refusal", async () => {
  const call = (caller: Caller) =>
    handler(() => caller)(
      rpc({ jsonrpc: "2.0", id: 4, method: "tools/call", params: { name: "list_courses", arguments: { as: "club" } } }),
    ).then(rpcResult);
  const pending = (await call({ ...OWNER, clubPending: true })).result as { content: { text: string }[]; isError?: boolean };
  assertEquals([pending.isError, JSON.parse(pending.content[0].text)], [true, { error: CLUB_PENDING, code: "CLUB_PENDING_APPROVAL" }]);
  const rejected = (await call({ ...OWNER, clubPending: true, clubRejection: REJECTED })).result as { content: { text: string }[] };
  assertEquals(JSON.parse(rejected.content[0].text), { error: clubRejectionMessage(REJECTED), code: "CLUB_REJECTED" });
});

Deno.test("get_my_account shows the rejection with reason and date for the club and the owned club", async () => {
  const account = accountTools.find((t) => t.name === "get_my_account")! as unknown as ToolDef;
  const query = {
    select: () => query,
    eq: () => query,
    maybeSingle: () =>
      Promise.resolve({ data: { name: "Club Nou", city: "Arad", approved_at: null, stripe_onboarding_complete: false }, error: null }),
  };
  const db = { from: () => query };
  const club = JSON.parse(
    (await runTool(account, {}, { ...context("CLUB"), clubPending: true, clubRejection: REJECTED, db } as unknown as ToolContext))
      .content[0].text,
  ).club as Logged;
  assertEquals([club.approved, club.pendingApproval, club.rejection], [false, clubRejectionMessage(REJECTED), shown(REJECTED)]);
  assertEquals(club.resubmitOnSite, "https://motionromania.ro/club/profile");
  const owned = JSON.parse(
    (await runTool(account, {}, { ...ownerContext(), clubPending: true, clubRejection: WITHDRAWN, db } as unknown as ToolContext))
      .content[0].text,
  ).ownedClub as Logged;
  assertEquals([owned.approved, owned.pendingApproval, owned.rejection], [false, clubRejectionMessage(WITHDRAWN), shown(WITHDRAWN)]);
  const pendingOwned = JSON.parse(
    (await runTool(account, {}, { ...ownerContext(), clubPending: true, db } as unknown as ToolContext)).content[0].text,
  ).ownedClub as Logged;
  assertEquals([pendingOwned.pendingApproval, pendingOwned.rejection], [CLUB_PENDING, undefined]);
});
const resubmitTool = () => (allTools as ToolDef[]).find((t) => t.name === "resubmit_club")!;

function resubmitDb(calls: unknown[][], error: Logged | null = null): SupabaseClient {
  const base = fakeDb(0, []) as unknown as Record<string, unknown>;
  return {
    ...base,
    rpc: (...args: unknown[]) => (calls.push(args), Promise.resolve({ data: null, error })),
  } as unknown as SupabaseClient;
}

Deno.test("resubmit_club sends the club back for review through resubmit_club, also while the club is rejected", async () => {
  const calls: unknown[][] = [];
  const rejectedClub = { ...context("CLUB"), clubPending: true, clubRejection: REJECTED, db: resubmitDb(calls) };
  assertEquals(JSON.parse((await runTool(resubmitTool(), {}, rejectedClub)).content[0].text), {
    id: rejectedClub.clubId,
    resubmitted: true,
    message: CLUB_RESUBMITTED,
    approval: CLUB_PENDING,
  });
  const owner = { ...ownerContext(), clubPending: true, clubRejection: WITHDRAWN, db: resubmitDb(calls) };
  await runTool(resubmitTool(), { as: "club" }, owner);
  assertEquals(calls, [
    ["resubmit_club", { p_club_id: rejectedClub.clubId }],
    ["resubmit_club", { p_club_id: OWNED_CLUB }],
  ]);
  assertEquals(errorOf(await runTool(resubmitTool(), {}, owner)).error, AS_CLUB_ONLY);
  assertEquals(calls.length, 2);
  assertEquals(CLUB_RESUBMITTED, "Clubul a fost retrimis la verificare.");
});

Deno.test("resubmit_club errors read like the site and fit the club's state", () => {
  const rejected = { clubPending: true, clubRejection: REJECTED };
  const pending = { clubPending: true, clubRejection: null };
  const approved = { clubPending: false, clubRejection: null };
  const notRejected = { code: "P0001", hint: "club_not_rejected", message: "Clubul nu este respins" };
  assertEquals([resubmitError(notRejected, rejected).message, resubmitError(notRejected, rejected).code], [
    RESUBMIT_ALREADY,
    "CLUB_NOT_REJECTED",
  ]);
  assertEquals(resubmitError(notRejected, pending).message, CLUB_PENDING);
  assertEquals(resubmitError(notRejected, approved).message, RESUBMIT_APPROVED);
  const forbidden = resubmitError({ code: "42501", hint: "club_forbidden" }, rejected);
  assertEquals([forbidden.message, forbidden.code], ["Doar proprietarul clubului poate cere o nouă verificare.", "CLUB_FORBIDDEN"]);
  const missing = resubmitError({ code: "PT404", hint: "club_not_found" }, rejected);
  assertEquals([missing.message, missing.code], ["Clubul nu există.", "NOT_FOUND"]);
  const other = resubmitError({ code: "08006", message: "connection lost" }, rejected);
  assertEquals([other.message, other.code], [RESUBMIT_FAILED, "RESUBMIT_FAILED"]);
});

Deno.test("through the MCP server a rejected club resubmits, and the next request sees it pending", async () => {
  const calls: unknown[][] = [];
  const club = { ...COACH, role: "CLUB" as const, clubId: OWNED_CLUB, clubPending: true };
  const serve = createHandler({
    resourceUrl: RESOURCE,
    authorizationServer: "http://127.0.0.1:54321/auth/v1",
    siteUrl: "https://motionromania.ro",
    tools: allTools as ToolDef[],
    clientFor: () => resubmitDb(calls),
    resolve: () => Promise.resolve(calls.length ? { ...club, clubRejection: null } : { ...club, clubRejection: REJECTED }),
  });
  const call = (name: string) =>
    serve(rpc({ jsonrpc: "2.0", id: 9, method: "tools/call", params: { name, arguments: {} } })).then(rpcResult);
  const text = async (name: string) => JSON.parse(((await call(name)).result as { content: { text: string }[] }).content[0].text);
  assertEquals((await text("list_courses")).code, "CLUB_REJECTED");
  assertEquals((await text("resubmit_club")).message, CLUB_RESUBMITTED);
  assertEquals(await text("list_courses"), { error: CLUB_PENDING, code: "CLUB_PENDING_APPROVAL" });
  assertEquals(calls, [["resubmit_club", { p_club_id: OWNED_CLUB }]]);
});

Deno.test("through the MCP server a club owner calling a club-only tool without as gets AS_CLUB_ONLY", async () => {
  const clubOnly = (allTools as ToolDef[]).filter((tool) => !tool.roles.includes("COACH"));
  assert(clubOnly.length > 5);
  for (const tool of clubOnly) {
    for (const params of [{ name: tool.name, arguments: {} }, { name: tool.name }]) {
      const result = (await rpcResult(
        await handler(() => OWNER)(rpc({ jsonrpc: "2.0", id: 10, method: "tools/call", params })),
      )).result as { content: { text: string }[]; isError?: boolean };
      assertEquals([result.isError, JSON.parse(result.content[0].text)], [true, { error: AS_CLUB_ONLY, code: "ROLE" }], tool.name);
    }
  }
  const plainCoach = await rpcResult(
    await handler(() => COACH)(
      rpc({ jsonrpc: "2.0", id: 11, method: "tools/call", params: { name: "resubmit_club", arguments: {} } }),
    ),
  );
  assert(!JSON.stringify(plainCoach).includes(AS_CLUB_ONLY), "a coach without a club does not get the owner text");
});
Deno.test("through the MCP server a tool for the other account type is refused in Romanian, not as an unknown tool", async () => {
  const tools = allTools as ToolDef[];
  const coachOnly = tools.filter((tool) => !tool.roles.includes("CLUB"));
  const clubOnly = tools.filter((tool) => !tool.roles.includes("COACH"));
  assert(coachOnly.length > 3 && clubOnly.length > 5);
  const clubCaller = { ...COACH, role: "CLUB" as const, clubId: OWNED_CLUB };
  const cases: [Caller, ToolDef[], string][] = [[clubCaller, coachOnly, COACH_TOOL_FOR_CLUB], [COACH, clubOnly, CLUB_TOOL_FOR_COACH]];
  for (const [caller, list, text] of cases) {
    for (const tool of list) {
      for (const params of [{ name: tool.name, arguments: {} }, { name: tool.name }]) {
        const result = (await rpcResult(
          await handler(() => caller)(rpc({ jsonrpc: "2.0", id: 12, method: "tools/call", params })),
        )).result as { content: { text: string }[]; isError?: boolean };
        assertEquals([result.isError, JSON.parse(result.content[0].text)], [true, { error: text, code: "ROLE" }], tool.name);
      }
    }
  }
  const unknown = await rpcResult(
    await handler(() => clubCaller)(
      rpc({ jsonrpc: "2.0", id: 13, method: "tools/call", params: { name: "no_such_tool", arguments: {} } }),
    ),
  );
  assert(!JSON.stringify(unknown).includes(COACH_TOOL_FOR_CLUB), "an unknown tool stays the SDK's answer");
});
Deno.test("list_camp_enrollments gives the child's age at the camp start, never the birth date", async () => {
  const tool = (allTools as ToolDef[]).find((t) => t.name === "list_camp_enrollments")!;
  const rows = [
    { id: "e1", status: "ACTIVE", created_at: "2026-12-01T10:00:00Z", child: { id: "c1", name: "Ana Pop", birth_date: "2016-07-11" }, adult: null },
    { id: "e2", status: "PENDING", created_at: "2026-12-02T10:00:00Z", child: { id: "c2", name: "Ion Pop", birth_date: "2016-07-10" }, adult: null },
    { id: "e3", status: "ACTIVE", created_at: "2026-12-03T10:00:00Z", child: null, adult: { id: "a1", name: "Maria Pop" } },
  ];
  const db = (periodStart: string | null) => ({
    from: (table: string) => {
      const query = {
        select: () => query,
        eq: () => query,
        in: () => query,
        order: () => Promise.resolve({ data: rows, error: null }),
        maybeSingle: () => Promise.resolve({ data: table === "camps" ? { period_start: periodStart } : null, error: null }),
      };
      return query;
    },
  });
  const run = async (periodStart: string | null) =>
    JSON.parse((await runTool(tool, { campId: OWNED_CLUB }, { ...context("COACH"), db: db(periodStart) } as unknown as ToolContext)).content[0].text)
      .participants as Logged[];
  const atStart = await run("2027-07-10");
  assertEquals(atStart.map((p) => [p.name, p.kind, p.age]), [["Ana Pop", "child", 10], ["Ion Pop", "child", 11], ["Maria Pop", "adult", null]]);
  assert(atStart.every((p) => !("birthDate" in p)), "no birth date leaves the tool");
  assert(!JSON.stringify(atStart).includes("2016-07"), "no birth date in any field");
  assertEquals((await run(null)).map((p) => p.age), [10, 10, null]);
});

Deno.test("card payments ask for the chosen Stripe account only when a coach owns a club", async () => {
  const tool = paymentTools.find((t) => t.name === "get_card_payments_month")! as unknown as ToolDef;
  const calls: unknown[][] = [];
  const withDb = (ctx: ToolContext): ToolContext => ({
    ...ctx,
    db: {
      rpc: (...args: unknown[]) => (calls.push(args), Promise.resolve({ data: [{ gross: 0 }], error: null })),
    } as unknown as SupabaseClient,
  });
  await runTool(tool, {}, withDb(ownerContext()));
  await runTool(tool, { as: "club" }, withDb(ownerContext()));
  await runTool(tool, {}, withDb(context("COACH")));
  await runTool(tool, {}, withDb(context("CLUB")));
  assertEquals(calls, [
    ["get_card_payments_month", { p_as: "coach" }],
    ["get_card_payments_month", { p_as: "club" }],
    ["get_card_payments_month"],
    ["get_card_payments_month"],
  ]);
});

Deno.test("get_my_account tells a club owner which club he owns and how to act for it", async () => {
  const tool = accountTools.find((t) => t.name === "get_my_account")! as unknown as ToolDef;
  const query = {
    select: () => query,
    eq: () => query,
    maybeSingle: () => Promise.resolve({ data: { name: "Club Nou", approved_at: null, stripe_onboarding_complete: false }, error: null }),
  };
  const ctx = { ...ownerContext(), db: { from: () => query } } as unknown as ToolContext;
  const asCoach = JSON.parse((await runTool(tool, {}, ctx)).content[0].text) as Logged;
  assertEquals(asCoach.role, "COACH");
  assertEquals(asCoach.club, null);
  const owned = asCoach.ownedClub as Logged;
  assertEquals([owned.id, owned.name, owned.approved, owned.actingAs], [OWNED_CLUB, "Club Nou", false, "coach"]);
  const asClub = JSON.parse((await runTool(tool, { as: "club" }, ctx)).content[0].text) as Logged;
  assertEquals(asClub.role, "CLUB");
  assertEquals((asClub.club as Logged).id, OWNED_CLUB);
  assertEquals((asClub.ownedClub as Logged).actingAs, "club");
  assertMatch((asClub.onlinePayments as Logged).link as string, /\/club\/stripe$/);
  const plain = JSON.parse((await runTool(tool, {}, { ...ctx, ownedClubId: null })).content[0].text) as Logged;
  assertEquals(plain.ownedClub, undefined);
});

Deno.test("hero URLs must be public https addresses", () => {
  assertEquals(checkImageUrl("https://images.example.com/a.jpg").hostname, "images.example.com");
  for (const bad of [
    "http://images.example.com/a.jpg",
    "https://127.0.0.1/a.jpg",
    "https://[::1]/a.jpg",
    "https://localhost/a.jpg",
    "https://intranet/a.jpg",
    "https://printer.local/a.jpg",
    "https://user:pass@images.example.com/a.jpg",
    "not a url",
  ]) {
    assertThrows(() => checkImageUrl(bad), ToolError, undefined, bad);
  }
});

Deno.test("only JPEG, PNG and WebP bytes are accepted as images", () => {
  assertEquals(sniffImage(new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 0, 0, 0, 0, 0, 0, 0]))?.ext, "jpg");
  assertEquals(
    sniffImage(new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]))?.ext,
    "png",
  );
  const webp = new Uint8Array([0x52, 0x49, 0x46, 0x46, 0, 0, 0, 0, 0x57, 0x45, 0x42, 0x50]);
  assertEquals(sniffImage(webp)?.ext, "webp");
  assertEquals(sniffImage(new TextEncoder().encode("<svg onload=alert(1)>")), null);
});

Deno.test("photo redirects are checked before each request, never followed blindly", async () => {
  const jpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 0, 0, 0, 0, 0, 0, 0]);
  const site = (routes: Record<string, string | "image">) => {
    const asked: string[] = [];
    const addresses: string[] = [];
    const fetcher: Transport = (input, address) => {
      const url = String(input);
      asked.push(url);
      addresses.push(address);
      const route = routes[url];
      if (route === "image") return Promise.resolve(new Response(jpeg, { status: 200 }));
      if (route) return Promise.resolve(new Response(null, { status: 302, headers: { location: route } }));
      return Promise.resolve(new Response(null, { status: 404 }));
    };
    return { asked, addresses, fetcher };
  };

  const ok = site({ "https://a.example/p.jpg": "/img/p.jpg", "https://a.example/img/p.jpg": "image" });
  assertEquals((await downloadImage("https://a.example/p.jpg", ok.fetcher, publicDns)).ext, "jpg");
  assertEquals(ok.asked, ["https://a.example/p.jpg", "https://a.example/img/p.jpg"]);
  // The connection goes to the address that was checked, never to a new lookup.
  assertEquals(ok.addresses, ["93.184.216.34", "93.184.216.34"]);

  for (const inside of ["http://127.0.0.1/admin", "https://localhost/x", "https://10.0.0.5/x", "http://a.example/x"]) {
    const bad = site({ "https://a.example/p.jpg": inside });
    await assertRejects(() => downloadImage("https://a.example/p.jpg", bad.fetcher, publicDns), ToolError);
    assertEquals(bad.asked, ["https://a.example/p.jpg"]);
  }

  const loop = site({ "https://a.example/1": "https://a.example/2", "https://a.example/2": "https://a.example/1" });
  await assertRejects(() => downloadImage("https://a.example/1", loop.fetcher, publicDns), ToolError, "prea multe");
  assertEquals(loop.asked.length, 4);

  // A public name that resolves to an inside address is refused before any
  // request, on the first address and on every redirect target.
  const dns: Resolver = (host) =>
    Promise.resolve(host === "evil.example" ? ["93.184.216.34", "169.254.169.254"] : host === "v6.example" ? ["::ffff:10.0.0.1"] : ["93.184.216.34"]);
  const first = site({});
  await assertRejects(() => downloadImage("https://evil.example/p.jpg", first.fetcher, dns), ToolError, "publică");
  assertEquals(first.asked, []);
  for (const target of ["https://evil.example/p.jpg", "https://v6.example/p.jpg"]) {
    const hop = site({ "https://a.example/p.jpg": target });
    await assertRejects(() => downloadImage("https://a.example/p.jpg", hop.fetcher, dns), ToolError, "publică");
    assertEquals(hop.asked, ["https://a.example/p.jpg"]);
  }
  const nowhere = site({});
  await assertRejects(() => downloadImage("https://gone.example/p.jpg", nowhere.fetcher, () => Promise.resolve([])), ToolError, "serverul");
  assertEquals(nowhere.asked, []);
});

const publicDns: Resolver = () => Promise.resolve(["93.184.216.34"]);

Deno.test("only public unicast addresses count as public", () => {
  for (const ip of [
    "127.0.0.1", "10.1.2.3", "172.16.0.1", "172.31.255.255", "192.168.1.1", "169.254.169.254", "100.64.0.1",
    "0.0.0.0", "224.0.0.1", "::1", "::", "fe80::1", "fd00::1", "fc12::5", "::ffff:127.0.0.1", "::ffff:a00:1",
    "64:ff9b::a00:1", "2002:a00:1::1", "2001:db8::1", "not-an-ip",
  ]) assert(isPrivateAddress(ip), ip);
  for (const ip of ["93.184.216.34", "8.8.8.8", "172.32.0.1", "2606:4700::1111", "::ffff:8.8.8.8", "2a00:1450:4001::1"]) {
    assert(!isPrivateAddress(ip), ip);
  }
});

Deno.test("public Google Drive links of one file all download the same way", async () => {
  const direct = "https://drive.usercontent.google.com/download?id=1AbCdEfGhIjKlMn&export=download";
  for (const raw of [
    "https://drive.google.com/file/d/1AbCdEfGhIjKlMn/view?usp=sharing",
    "https://drive.google.com/uc?export=download&id=1AbCdEfGhIjKlMn",
    "https://drive.google.com/open?id=1AbCdEfGhIjKlMn",
    "https://docs.google.com/uc?id=1AbCdEfGhIjKlMn&export=view",
  ]) assertEquals(directDriveUrl(new URL(raw)).href, direct);
  assertThrows(() => directDriveUrl(new URL("https://drive.google.com/drive/folders/1AbCdEfGhIjKlMn")), ToolError, "dosar");
  for (const raw of [
    "https://drive.google.com/file/d/1AbCdEfGhIjKlMn/view?usp=sharing&resourcekey=0-AbC_d",
    "https://drive.google.com/uc?export=download&id=1AbCdEfGhIjKlMn&resourcekey=0-AbC_d",
  ]) assertEquals(directDriveUrl(new URL(raw)).href, `${direct}&resourcekey=0-AbC_d`);
  assertEquals(directDriveUrl(new URL("https://a.example/x.jpg")).href, "https://a.example/x.jpg");

  const page: Transport = (url) => {
    assertEquals(String(url), direct);
    return Promise.resolve(new Response("<html>Sign in</html>", { status: 200, headers: { "content-type": "text/html" } }));
  };
  await assertRejects(
    () => downloadImage("https://drive.google.com/file/d/1AbCdEfGhIjKlMn/view", page, publicDns),
    ToolError,
    "Oricine are linkul",
  );
  const html: Transport = () => Promise.resolve(new Response("<html></html>", { headers: { "content-type": "text/html" } }));
  await assertRejects(() => downloadImage("https://a.example/p", html, publicDns), ToolError, "pagină web");
});

Deno.test("a download cut off midway is a clear error, not a crash", async () => {
  const body = new ReadableStream<Uint8Array>({
    pull(controller) {
      controller.enqueue(new Uint8Array([0xff, 0xd8, 0xff]));
      controller.error(new TypeError("connection reset"));
    },
  });
  const cut: Transport = () => Promise.resolve(new Response(body));
  const error = await assertRejects(() => downloadImage("https://a.example/p.jpg", cut, publicDns), ToolError, "întrerupt");
  assertEquals((error as ToolError).code, "DOWNLOAD");
});

Deno.test("roster counts open sessions plus dated packages valid on the session day", () => {
  const pack = (valid_from: string, valid_until: string, sessions = 8, sessions_used = 3) => ({
    sessions,
    sessions_used,
    valid_from,
    valid_until,
  });
  assertEquals(sessionsAvailable(0, [pack("2026-12-01", "2026-12-31")], "2026-12-15"), 5);
  assertEquals(sessionsAvailable(2, [pack("2026-12-01", "2026-12-31")], "2026-12-31"), 7);
  assertEquals(sessionsAvailable(2, [pack("2026-11-01", "2026-11-30")], "2026-12-01"), 2);
  assertEquals(sessionsAvailable(-1, [pack("2027-01-01", "2027-01-31")], "2026-12-15"), 0);
  assertEquals(sessionsAvailable(null, null, "2026-12-15"), 0);
});

Deno.test("a single-price camp shows its price items like the site's edit form", () => {
  assertEquals(singlePriceOf({ pricing_mode: "by_age", price: 0 }, []), null);
  const legacy = singlePriceOf({ pricing_mode: "single", price: 90000 }, [
    { name: "Cazare", amount: 60000, description: null },
    { name: "Masă", amount: 30000, description: "3 mese" },
  ]);
  assertEquals(legacy?.total, 90000);
  assertEquals(legacy?.components.map((c) => c.name), ["Cazare", "Masă"]);
  assertEquals(singlePriceOf({ pricing_mode: "single", price: 50000 }, [])?.components, [
    { name: "Participare", amount: 50000, description: null },
  ]);
});

Deno.test("camp slugs and age categories", () => {
  assertEquals(slugFromTitle("Tabără de vară Șoimii 2027!"), "tabara-de-vara-soimii-2027");
  assertEquals(overlappingAges([{ ageFrom: 6, ageTo: 9 }, { ageFrom: 10, ageTo: 14 }]), false);
  assertEquals(overlappingAges([{ ageFrom: 6, ageTo: 10 }, { ageFrom: 10, ageTo: 14 }]), true);
});

Deno.test("delete_location deletes through the atomic database check and maps its answers", async () => {
  const tool = locationTools.find((t) => t.name === "delete_location")!;
  const locationId = crypto.randomUUID();
  const run = (answer: { data: unknown; error: unknown }) => {
    const calls: unknown[] = [];
    const db = { rpc: (name: string, args: unknown) => {
      calls.push([name, args]);
      return Promise.resolve(answer);
    } };
    return { calls, result: tool.run({ id: locationId } as never, { db } as unknown as ToolContext) };
  };
  const ok = run({ data: locationId, error: null });
  assertEquals(await ok.result, { id: locationId, deleted: true });
  assertEquals(ok.calls, [["delete_unused_location", { p_location_id: locationId }]]);
  const used = run({ data: null, error: { code: "23503", message: "x", hint: "location_in_use" } });
  const refused = await assertRejects(() => used.result, ToolError, LOCATION_IN_USE);
  assertEquals((refused as ToolError).code, "HAS_HISTORY");
  assertMatch(LOCATION_IN_USE, /competiții/);
  await assertRejects(() => run({ data: null, error: null }).result, ToolError, "nu mai există");
});

Deno.test("removing an age limit on update checks the cleared value, not the old one", () => {
  const current = { age_from: 8, age_to: 12 };
  checkUpdatedAges({ age_from: 15, age_to: null }, current);
  checkUpdatedAges({ age_to: null }, current);
  checkUpdatedAges({ age_from: null, age_to: 5 }, current);
  assertThrows(() => checkUpdatedAges({ age_from: 15 }, current), ToolError, "Vârsta minimă");
  assertThrows(() => checkUpdatedAges({ age_to: 5 }, current), ToolError, "Vârsta minimă");
});

function chain(result: unknown, calls: unknown[][] = []): unknown {
  const builder: unknown = new Proxy({}, {
    get: (_target, prop) => {
      if (prop === "then") return (resolve: (value: unknown) => void) => resolve(result);
      return (...args: unknown[]) => {
        calls.push([prop, ...args]);
        return builder;
      };
    },
  });
  return builder;
}

const photoTool = (name: string) => photoTools.find((t) => t.name === name)! as unknown as ToolDef;
const COURSE_ID = "22222222-2222-4222-8222-222222222222";

Deno.test("photo places resolve to the caller's club, own profile or the given offer", () => {
  const club = { role: "CLUB" as const, clubId: "33333333-3333-4333-8333-333333333333", userId: COACH.userId };
  assertEquals(placeTarget(club, "club_logo"), club.clubId);
  assertEquals(placeTarget(COACH, "profile_photo"), COACH.userId);
  assertEquals(placeTarget(COACH, "camp_gallery", COURSE_ID), COURSE_ID);
  assertThrows(() => placeTarget(COACH, "club_hero"), ToolError, "club");
  assertThrows(() => placeTarget(OWNER, "club_logo"), ToolError, AS_CLUB_ONLY);
  assertEquals(placeTarget({ ...OWNER, role: "CLUB", clubId: OWNED_CLUB }, "club_logo"), OWNED_CLUB);
  assertThrows(() => placeTarget(club, "profile_photo"), ToolError, "antrenor");
  assertThrows(() => placeTarget(COACH, "course_gallery"), ToolError, "id-ul");
});

Deno.test("gallery order and captions follow the site rules", () => {
  const rows = ["a", "b", "c", "d"].map((id) => ({ id }));
  assertEquals(reorder(rows, "c", 1).map((r) => r.id), ["c", "a", "b", "d"]);
  assertEquals(reorder(rows, "a", 9).map((r) => r.id), ["b", "c", "d", "a"]);
  assertEquals(reorder(rows, "b", 2).map((r) => r.id), ["a", "b", "c", "d"]);
  assertThrows(() => reorder(rows, "x", 1), ToolError);
  assertEquals(cleanCaption("  Încălzirea  "), "Încălzirea");
  assertEquals(cleanCaption("   "), null);
  assertThrows(() => cleanCaption("x".repeat(CAPTION_MAX + 1)), ToolError, "60");
  assertEquals(GALLERY_MAX, 12);
});

Deno.test("gallery uploads need the parents' consent confirmed", () => {
  const input = photoTool("add_gallery_photo_from_url").input;
  const base = { kind: "camp", id: COURSE_ID, imageUrl: "https://example.com/a.jpg" };
  assert(input.safeParse({ ...base, consentConfirmed: true }).success);
  assert(!input.safeParse({ ...base, consentConfirmed: false }).success);
  assert(!input.safeParse(base).success);
});

Deno.test("a full gallery is refused before anything is downloaded", async () => {
  const rows = Array.from({ length: 12 }, (_, i) => ({ id: `p${i}`, storage_path: `x/${i}.jpg`, display_order: i, caption: null }));
  const db = {
    rpc: () => Promise.resolve({ data: true, error: null }),
    from: () => chain({ data: rows, error: null }),
    storage: { from: () => ({ upload: () => Promise.reject(new Error("must not upload")) }) },
  };
  const ctx = { ...COACH, db, now: () => new Date() } as unknown as ToolContext;
  const run = photoTool("add_gallery_photo_from_url").run({
    kind: "course",
    id: COURSE_ID,
    imageUrl: "https://example.com/a.jpg",
    consentConfirmed: true,
  } as never, ctx);
  const error = await assertRejects(() => run, ToolError, "12 poze");
  assertEquals((error as ToolError).code, "GALLERY_FULL");
});

Deno.test("an upload link is created for the exact place and refused by RLS for others", async () => {
  const tool = photoTool("create_photo_upload_link");
  const make = (insert: { data: unknown; error: unknown }) => {
    const calls: unknown[][] = [];
    let n = 0;
    const db = { from: () => chain(n++ === 0 ? { data: null, error: null } : insert, calls) };
    const ctx = { ...COACH, db, siteUrl: "https://motion.test/", now: () => new Date("2026-12-10T10:00:00Z") } as unknown as ToolContext;
    return { calls, ctx };
  };
  const ok = make({ data: { id: "44444444-4444-4444-8444-444444444444", expires_at: "2026-12-10T10:30:00Z" }, error: null });
  const result = await tool.run({ place: "camp_gallery", id: COURSE_ID } as never, ok.ctx) as Logged;
  assertEquals(result.url, "https://motion.test/incarca-poze/44444444-4444-4444-8444-444444444444");
  assertEquals(result.id, COURSE_ID);
  assert(ok.calls.some((c) => c[0] === "lt" && c[1] === "expires_at"));
  const inserted = ok.calls.find((c) => c[0] === "insert")![1];
  // client_id is filled by the database from the token, never sent by the caller.
  assertEquals(inserted, { place: "camp_gallery", target_id: COURSE_ID });
  const refused = make({ data: null, error: { code: "42501", message: "new row violates row-level security policy" } });
  const error = await assertRejects(() => tool.run({ place: "camp_gallery", id: COURSE_ID } as never, refused.ctx), ToolError);
  assertEquals((error as ToolError).code, "NOT_FOUND");
});

Deno.test("photo tools are limited to the right roles", () => {
  const roles = (name: string) => photoTool(name).roles;
  assertEquals(roles("set_club_image_from_url"), ["CLUB"]);
  assertEquals(roles("clear_club_image"), ["CLUB"]);
  assertEquals(roles("set_profile_photo_from_url"), ["COACH"]);
  assertEquals(roles("clear_profile_photo"), ["COACH"]);
  assertEquals(photoTool("delete_gallery_photo").kind, "destructive");
  assertEquals(photoTool("list_photos").kind, "read");
});

Deno.test("moving a gallery photo is one database call, never row by row", async () => {
  const calls: unknown[][] = [];
  const rpcCalls: unknown[][] = [];
  const db = {
    rpc: (name: string, args: unknown) => {
      rpcCalls.push([name, args]);
      return Promise.resolve({ data: COURSE_ID, error: null });
    },
    from: () => chain({ data: [], error: null }, calls),
    storage: { from: () => ({ getPublicUrl: () => ({ data: { publicUrl: "u" } }) }) },
  };
  const ctx = { ...COACH, db, now: () => new Date() } as unknown as ToolContext;
  const photoId = "55555555-5555-4555-8555-555555555555";
  const result = await photoTool("move_gallery_photo").run({ kind: "course", photoId, position: 2 } as never, ctx) as Logged;
  assertEquals(rpcCalls, [["move_gallery_photo", { p_kind: "course", p_photo_id: photoId, p_position: 2 }]]);
  assert(!calls.some((c) => c[0] === "update"));
  assertEquals(result.id, COURSE_ID);
});

Deno.test("a gallery photo stays when its file cannot be removed", async () => {
  const calls: unknown[][] = [];
  const db = {
    rpc: () => Promise.resolve({ data: true, error: null }),
    from: () => chain({ data: { course_id: COURSE_ID, storage_path: `${COURSE_ID}/gallery/a.jpg` }, error: null }, calls),
    storage: {
      from: () => ({
        remove: () => Promise.resolve({ data: [], error: { message: "down" } }),
        list: () => Promise.resolve({ data: [{ name: "a.jpg" }], error: null }),
      }),
    },
  };
  const ctx = { ...COACH, db, now: () => new Date() } as unknown as ToolContext;
  const photoId = "55555555-5555-4555-8555-555555555555";
  const error = await assertRejects(
    () => photoTool("delete_gallery_photo").run({ kind: "course", photoId } as never, ctx),
    ToolError,
    "a rămas în galerie",
  );
  assertEquals((error as ToolError).code, "STORAGE");
  assert(!calls.some((c) => c[0] === "delete"));
});

Deno.test("a replaced image keeps its new file when the write may have gone through", async () => {
  const removed: string[] = [];
  let reads = 0;
  const slot = { table: "clubs", column: "logo_storage_path", id: COURSE_ID, bucket: "club-assets", folder: `${COURSE_ID}/logo` };
  let uploaded = "";
  const db = {
    from: () =>
      chain(
        reads++ === 0
          ? { data: { logo_storage_path: "old.jpg" }, error: null }
          : reads === 2
          ? { data: null, error: { code: "57014", message: "timeout" } }
          : { data: { logo_storage_path: uploaded }, error: null },
      ),
    storage: {
      from: () => ({
        upload: (path: string) => {
          uploaded = path;
          return Promise.resolve({ error: null });
        },
        remove: (paths: string[]) => {
          removed.push(...paths);
          return Promise.resolve({ data: paths, error: null });
        },
      }),
    },
  };
  const ctx = { ...COACH, db } as unknown as ToolContext;
  const image = { bytes: new Uint8Array([0xff, 0xd8, 0xff]), ext: "jpg", type: "image/jpeg" };
  await assertRejects(() => writeColumnImage(ctx, slot, image), ToolError);
  assertEquals(removed, []);
});

const STREAM = (text: string | Uint8Array) => {
  const bytes = typeof text === "string" ? new TextEncoder().encode(text) : text;
  let sent = false;
  return {
    read: (p: Uint8Array) => {
      if (sent) return Promise.resolve(null);
      sent = true;
      p.set(bytes.subarray(0, p.length));
      return Promise.resolve(Math.min(bytes.length, p.length));
    },
  };
};

Deno.test("the pinned connection reads plain, chunked, redirect and oversized answers", async () => {
  const plain = await readHttpResponse(STREAM("HTTP/1.1 200 OK\r\nContent-Length: 3\r\nContent-Type: image/jpeg\r\n\r\nabcEXTRA"));
  assertEquals(plain.status, 200);
  assertEquals(new TextDecoder().decode(await plain.arrayBuffer()), "abc");
  const chunked = await readHttpResponse(STREAM("HTTP/1.1 200 OK\r\nTransfer-Encoding: chunked\r\n\r\n2\r\nab\r\n3;x=1\r\ncde\r\n0\r\n\r\n"));
  assertEquals(new TextDecoder().decode(await chunked.arrayBuffer()), "abcde");
  const moved = await readHttpResponse(STREAM("HTTP/1.1 302 Found\r\nLocation: /img.jpg\r\n\r\n"));
  assertEquals([moved.status, moved.headers.get("location")], [302, "/img.jpg"]);
  await assertRejects(() => readHttpResponse(STREAM("HTTP/1.1 200 OK\r\nContent-Length: 99999999\r\n\r\n")), ToolError, "8 MB");
  await assertRejects(() => readHttpResponse(STREAM("HTTP/1.1 200 OK\r\nContent-Length: 10\r\n\r\nabc")), ToolError, "întrerupt");
  await assertRejects(() => readHttpResponse(STREAM("SSH-2.0-OpenSSH\r\n\r\n")), ToolError, "nu îl pot citi");
  const broken = { read: () => Promise.reject(new Error("reset")) };
  await assertRejects(() => readHttpResponse(broken), ToolError, "întrerupt");
});

Deno.test("the 10 second limit covers the DNS lookup too", async () => {
  const hanging: Resolver = () => new Promise(() => {});
  const never: Transport = () => Promise.reject(new Error("must not connect"));
  const started = Date.now();
  await assertRejects(() => downloadImage("https://slow.example/p.jpg", never, hanging, 50), ToolError, "prea mult");
  assert(Date.now() - started < 2000);
  const slowServer: Transport = () => new Promise(() => {});
  await assertRejects(() => downloadImage("https://a.example/p.jpg", slowServer, publicDns, 50), ToolError, "prea mult");
});

const PARTS = (...texts: string[]) => {
  const queue = texts.map((t) => new TextEncoder().encode(t));
  return {
    read: (p: Uint8Array) => {
      const next = queue.shift();
      if (!next) return Promise.resolve(null);
      p.set(next);
      return Promise.resolve(next.length);
    },
  };
};
const OK_CHUNKED = "HTTP/1.1 200 OK\r\nTransfer-Encoding: chunked\r\n\r\n";

Deno.test("a chunked body cut before its full terminator is refused, not saved truncated", async () => {
  for (const body of ["2\r\nab\r\n0\r\n", "2\r\nab\r\n0", "2\r\nab\r\n", "2\r\nab", "2\r\nabX\r\n0\r\n\r\n", "5\r\nab"]) {
    await assertRejects(() => readHttpResponse(STREAM(OK_CHUNKED + body)), ToolError, "întrerupt", body);
  }
  const trailers = await readHttpResponse(PARTS(OK_CHUNKED, "2\r\nab\r\n", "0\r\nX-Sum: 1\r\n\r\n"));
  assertEquals(new TextDecoder().decode(await trailers.arrayBuffer()), "ab");
});

Deno.test("informational 1xx answers, Early Hints included, are skipped for the final one", async () => {
  const hinted = await readHttpResponse(STREAM(
    "HTTP/1.1 103 Early Hints\r\nLink: </a.css>; rel=preload\r\n\r\nHTTP/1.1 100 Continue\r\n\r\n" +
      "HTTP/1.1 200 OK\r\nContent-Length: 2\r\nX-Final: yes\r\n\r\nok",
  ));
  assertEquals([hinted.status, hinted.headers.get("x-final"), hinted.headers.get("link")], [200, "yes", null]);
  assertEquals(new TextDecoder().decode(await hinted.arrayBuffer()), "ok");
  const split = await readHttpResponse(PARTS("HTTP/1.1 103 Early Hints\r\n", "\r\nHTTP/1.1 302 Fo", "und\r\nLocation: /x\r\n\r\n"));
  assertEquals([split.status, split.headers.get("location")], [302, "/x"]);
  await assertRejects(() => readHttpResponse(STREAM("HTTP/1.1 103 Early Hints\r\n\r\n")), ToolError, "întrerupt");
  await assertRejects(() => readHttpResponse(STREAM("HTTP/1.1 103 Early Hints\r\n\r\n".repeat(12))), ToolError, "nu îl pot citi");
});

Deno.test("a connection that opens after the deadline is closed and the request never leaves", async () => {
  const sent: Uint8Array[] = [];
  let closed = 0;
  let handshakes = 0;
  const fakeConn = (handshakeMs = 0) => ({
    handshake: () => new Promise<void>((resolve) => setTimeout(resolve, handshakeMs)),
    write: (p: Uint8Array) => {
      sent.push(p);
      return Promise.resolve(p.length);
    },
    read: () => Promise.resolve(null),
    close: () => {
      closed++;
    },
  });
  const realConnect = Deno.connect;
  const realStartTls = Deno.startTls;
  const stub = (name: "connect" | "startTls", value: unknown) =>
    Object.defineProperty(Deno, name, { value, configurable: true, writable: true });
  try {
    stub("connect", () => new Promise((resolve) => setTimeout(() => resolve(fakeConn()), 60)));
    stub("startTls", () => {
      handshakes++;
      return Promise.resolve(fakeConn());
    });
    await assertRejects(
      () => pinnedTransport(new URL("https://a.example/p.jpg"), "93.184.216.34", AbortSignal.timeout(10)),
      ToolError,
      "prea mult",
    );
    assertEquals([sent.length, handshakes], [0, 0]);
    assert(closed >= 1);

    // The deadline passing during the TLS handshake stops it the same way.
    closed = 0;
    stub("connect", () => Promise.resolve(fakeConn()));
    stub("startTls", () => new Promise((resolve) => setTimeout(() => resolve(fakeConn()), 60)));
    await assertRejects(
      () => pinnedTransport(new URL("https://a.example/p.jpg"), "93.184.216.34", AbortSignal.timeout(10)),
      ToolError,
      "prea mult",
    );
    assertEquals(sent.length, 0);
    assert(closed >= 1);

    // Remus' case: startTls returns at once, the TLS handshake itself ends
    // after the deadline. Not one byte of the HTTP request may be written.
    closed = 0;
    let handshakeDone = false;
    stub("connect", () => Promise.resolve(fakeConn()));
    stub("startTls", () => {
      const conn = fakeConn(60);
      const handshake = conn.handshake;
      conn.handshake = () => handshake().then(() => {
        handshakeDone = true;
      });
      return Promise.resolve(conn);
    });
    await assertRejects(
      () => pinnedTransport(new URL("https://a.example/p.jpg"), "93.184.216.34", AbortSignal.timeout(10)),
      ToolError,
      "prea mult",
    );
    assert(handshakeDone);
    assertEquals(sent.length, 0);
    assert(closed >= 1);
  } finally {
    stub("connect", realConnect);
    stub("startTls", realStartTls);
  }
});

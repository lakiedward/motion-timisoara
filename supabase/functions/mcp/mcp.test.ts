import { assert, assertEquals, assertMatch, assertRejects, assertThrows } from "https://deno.land/std@0.177.0/testing/asserts.ts";
import type { SupabaseClient } from "npm:@supabase/supabase-js@2.108.2";
import { z } from "npm:zod@4.3.6";
import {
  type AuthFailure,
  type Caller,
  resolveCaller,
  revokeOwnGrant,
  ROLE_REFUSED,
  type ToolContext,
} from "./context.ts";
import { defineTool, runTool, type ToolDef } from "./lib/define.ts";
import { fromDb, NOT_FOUND, ToolError } from "./lib/errors.ts";
import { checkImageUrl, downloadImage, sniffImage } from "./lib/hero.ts";
import { sessionsAvailable } from "./tools/sessions.ts";
import { LOCATION_IN_USE, locationTools } from "./tools/locations.ts";
import { CAPTION_MAX, cleanCaption, GALLERY_MAX, photoTools, placeTarget, reorder } from "./tools/photos.ts";
import { checkUpdatedAges } from "./tools/shared.ts";
import { targetIdOf, WRITE_LIMIT } from "./lib/journal.ts";
import { createHandler, protectedResourceMetadata } from "./server.ts";
import { allTools } from "./tools/index.ts";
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

function authDb(options: { sessionAlive: boolean; role?: string; enabled?: boolean; clientId?: string }) {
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
    const fetcher = ((input: URL | string, init?: RequestInit) => {
      const url = String(input);
      asked.push(url);
      assertEquals(init?.redirect, "manual");
      const route = routes[url];
      if (route === "image") return Promise.resolve(new Response(jpeg, { status: 200 }));
      if (route) return Promise.resolve(new Response(null, { status: 302, headers: { location: route } }));
      return Promise.resolve(new Response(null, { status: 404 }));
    }) as typeof fetch;
    return { asked, fetcher };
  };

  const ok = site({ "https://a.example/p.jpg": "/img/p.jpg", "https://a.example/img/p.jpg": "image" });
  assertEquals((await downloadImage("https://a.example/p.jpg", ok.fetcher)).ext, "jpg");
  assertEquals(ok.asked, ["https://a.example/p.jpg", "https://a.example/img/p.jpg"]);

  for (const inside of ["http://127.0.0.1/admin", "https://localhost/x", "https://10.0.0.5/x", "http://a.example/x"]) {
    const bad = site({ "https://a.example/p.jpg": inside });
    await assertRejects(() => downloadImage("https://a.example/p.jpg", bad.fetcher), ToolError);
    assertEquals(bad.asked, ["https://a.example/p.jpg"]);
  }

  const loop = site({ "https://a.example/1": "https://a.example/2", "https://a.example/2": "https://a.example/1" });
  await assertRejects(() => downloadImage("https://a.example/1", loop.fetcher), ToolError, "prea multe");
  assertEquals(loop.asked.length, 4);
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
  assertEquals(inserted, { place: "camp_gallery", target_id: COURSE_ID, client_id: COACH.clientId });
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

import { assertEquals } from "https://deno.land/std@0.177.0/testing/asserts.ts";
import { type CompanyLookup, parseAnafCompany } from "./_shared/company-cui.ts";
import {
  type CreateOwnClubDependencies,
  type CreateOwnClubFailure,
  createOwnClubHandler,
  type OwnClubRecord,
  parseCreateOwnClub,
  rpcFailure,
} from "./create-own-club/contract.ts";
import {
  type CreateOwnClubClient,
  createOwnClubDependencies,
  ownClubArguments,
} from "./create-own-club/dependencies.ts";

const userId = "00000000-0000-0000-0000-000000000001";
const sportId = "00000000-0000-0000-0000-000000000003";
const request = {
  clubName: " Triatlon Team Timișoara ",
  phone: "0712 345 678",
  companyCui: "RO 49252540",
  clubCity: " Timișoara ",
  sportIds: [sportId, sportId],
};

const found = parseAnafCompany("49252540", {
  found: [{
    date_generale: {
      cui: 49252540,
      denumire: "TITUS CLUB SWIM&FUN S.R.L.",
      adresa: "JUD. TIMIŞ, GHIRODA",
      nrRegCom: "J2023004752357",
      stare_inregistrare: "INREGISTRAT din data 08.12.2023",
    },
    stare_inactiv: { dataRadiere: "", statusInactivi: false },
  }],
});

function post(body: unknown, authorization = "Bearer coach-token") {
  return new Request("https://local.test/create-own-club", {
    method: "POST",
    headers: authorization ? { Authorization: authorization } : {},
    body: typeof body === "string" ? body : JSON.stringify(body),
  });
}

function harness(
  lookup: CompanyLookup = found,
  overrides: Partial<CreateOwnClubDependencies> = {},
) {
  const calls: string[] = [];
  let record: OwnClubRecord | undefined;
  const dependencies: CreateOwnClubDependencies = {
    getCaller: (token) => {
      calls.push("caller");
      return Promise.resolve(
        token === "coach-token" ? { id: userId, email: "titi@local.test" } : null,
      );
    },
    checkEligibility: () => {
      calls.push("eligibility");
      return Promise.resolve(null);
    },
    lookupCompany: () => {
      calls.push("anaf");
      return Promise.resolve(lookup);
    },
    createOwnClub: (input) => {
      calls.push("rpc");
      record = input;
      return Promise.resolve({ clubId: "club-1", clubName: input.payload.clubName });
    },
    ...overrides,
  };
  return {
    calls,
    record: () => record,
    handler: createOwnClubHandler(dependencies),
  };
}

Deno.test("parse takes the club fields of register-club without account fields", () => {
  assertEquals(parseCreateOwnClub(request), {
    clubName: "Triatlon Team Timișoara",
    phone: "0712345678",
    companyCui: "49252540",
    clubCity: "Timișoara",
    sportIds: [sportId],
  });
  assertEquals(
    parseCreateOwnClub({ ...request, clubCity: undefined, sportIds: undefined }),
    { ...parseCreateOwnClub(request)!, clubCity: null, sportIds: [] },
  );
  for (
    const value of [
      null,
      [],
      { ...request, clubName: "x" },
      { ...request, phone: "" },
      { ...request, companyCui: "49252541" },
      { ...request, companyCui: undefined },
      { ...request, sportIds: ["invalid"] },
      { ...request, clubCity: 5 },
      { ...request, email: "club@local.test" },
      { ...request, password: "secret" },
      { ...request, ownerUserId: userId },
      { ...request, as: "club" },
    ]
  ) assertEquals(parseCreateOwnClub(value), null);
});

Deno.test("a verified company creates the club with the ANAF name as checked name", async () => {
  const h = harness();
  const response = await h.handler(post(request));
  assertEquals(response.status, 200);
  assertEquals(await response.json(), {
    clubId: "club-1",
    clubName: "Triatlon Team Timișoara",
    companyVerified: true,
  });
  assertEquals(h.calls, ["caller", "eligibility", "anaf", "rpc"]);
  assertEquals(ownClubArguments(h.record()!), {
    p_user_id: userId,
    p_name: "Triatlon Team Timișoara",
    p_city: "Timișoara",
    p_phone: "0712345678",
    p_email: "titi@local.test",
    p_company_cui: "49252540",
    p_company_name: "TITUS CLUB SWIM&FUN S.R.L.",
    p_company_address: "JUD. TIMIŞ, GHIRODA",
    p_company_reg_number: "J2023004752357",
    p_anaf_checked_name: "TITUS CLUB SWIM&FUN S.R.L.",
    p_sport_ids: [sportId],
  });
});

Deno.test("an ANAF outage still creates the club as unverified, like register-club", async () => {
  const h = harness({ status: "unavailable" });
  const response = await h.handler(post(request));
  assertEquals(response.status, 200);
  assertEquals((await response.json()).companyVerified, false);
  const args = ownClubArguments(h.record()!);
  assertEquals(args.p_company_cui, "49252540");
  assertEquals(args.p_company_name, null);
  assertEquals(args.p_anaf_checked_name, null);
});

Deno.test("an unknown, deregistered or inactive CUI creates nothing", async () => {
  for (
    const [status, code] of [
      ["not_found", "CUI_NOT_FOUND"],
      ["deregistered", "CUI_DEREGISTERED"],
      ["inactive", "CUI_INACTIVE"],
    ] as const
  ) {
    const h = harness({ status });
    const response = await h.handler(post(request));
    assertEquals(response.status, 422);
    const body = await response.json();
    assertEquals(body.code, code);
    assertEquals(typeof body.error, "string");
    assertEquals(h.calls, ["caller", "eligibility", "anaf"]);
  }
});

Deno.test("missing or invalid sessions and bodies never reach ANAF or the database", async () => {
  for (const header of ["", "coach-token", "Bearer other-token"]) {
    const h = harness();
    const response = await h.handler(post(request, header));
    assertEquals(response.status, 401);
    assertEquals(h.calls.includes("anaf"), false);
  }
  const h = harness();
  assertEquals((await h.handler(post("{"))).status, 400);
  assertEquals((await h.handler(post({ ...request, phone: "1" }))).status, 400);
  assertEquals(
    (await h.handler(new Request("https://local.test", { method: "GET" }))).status,
    405,
  );
  assertEquals(h.calls.includes("anaf"), false);
});

Deno.test("an ineligible caller is refused before ANAF with a Romanian message", async () => {
  const expected: [CreateOwnClubFailure, number][] = [
    ["PROFILE_NOT_FOUND", 403],
    ["PROFILE_DISABLED", 403],
    ["ROLE_NOT_ELIGIBLE", 403],
    ["CLUB_ALREADY_OWNED", 409],
  ];
  for (const [code, status] of expected) {
    const h = harness(found, {
      checkEligibility: () => Promise.resolve(code),
    });
    const response = await h.handler(post(request));
    assertEquals(response.status, status);
    const body = await response.json();
    assertEquals(body.code, code);
    assertEquals(/[ăâîșț]/.test(body.error), true);
    assertEquals(h.calls, ["caller"]);
  }
});

Deno.test("database refusals map to the same codes and unknown errors stay generic", async () => {
  const expected: [string, CreateOwnClubFailure, number][] = [
    ["PROFILE_NOT_FOUND", "PROFILE_NOT_FOUND", 403],
    ["PROFILE_DISABLED", "PROFILE_DISABLED", 403],
    ["ROLE_NOT_ELIGIBLE", "ROLE_NOT_ELIGIBLE", 403],
    ["CLUB_ALREADY_OWNED", "CLUB_ALREADY_OWNED", 409],
    ["INVALID_REQUEST", "INVALID_REQUEST", 400],
    ["duplicate key value violates unique constraint", "SERVER_ERROR", 500],
  ];
  for (const [message, code, status] of expected) {
    assertEquals(rpcFailure(message), code);
    const h = harness(found, {
      createOwnClub: () => Promise.resolve({ error: rpcFailure(message) }),
    });
    const response = await h.handler(post(request));
    assertEquals(response.status, status);
    assertEquals((await response.json()).code, code);
  }
  const thrown = harness(found, {
    checkEligibility: () => Promise.reject(new Error("offline")),
  });
  assertEquals((await thrown.handler(post(request))).status, 500);
});

function client(
  profile: Record<string, unknown> | null,
  club: Record<string, unknown> | null,
  rpc: { data: unknown; error: { message: string } | null },
) {
  const rpcCalls: [string, Record<string, unknown>][] = [];
  const fake: CreateOwnClubClient = {
    auth: {
      getUser: (token) =>
        Promise.resolve({
          data: { user: token === "ok" ? { id: userId, email: "titi@local.test" } : null },
          error: token === "ok" ? null : { message: "invalid" },
        }),
    },
    from: (table) => ({
      select: () => ({
        eq: () => ({
          maybeSingle: () =>
            Promise.resolve({
              data: (table === "profiles" ? profile : club) as never,
              error: null,
            }),
        }),
      }),
    }),
    rpc: (name, args) => {
      rpcCalls.push([name, args]);
      return Promise.resolve(rpc);
    },
  };
  return { fake, rpcCalls };
}

Deno.test("the production adapter checks the live COACH profile and calls create_own_club", async () => {
  const anaf = () => Promise.resolve(found);
  const coach = { role: "COACH", enabled: true, deleted_at: null };
  const ok = client(coach, null, { data: { clubId: "club-1", clubName: "Club" }, error: null });
  const deps = createOwnClubDependencies(ok.fake, anaf);
  assertEquals(await deps.getCaller("ok"), { id: userId, email: "titi@local.test" });
  assertEquals(await deps.getCaller("bad"), null);
  assertEquals(await deps.checkEligibility(userId), null);
  const record = { userId, email: "titi@local.test", payload: parseCreateOwnClub(request)!, company: null };
  assertEquals(await deps.createOwnClub(record), { clubId: "club-1", clubName: "Club" });
  assertEquals(ok.rpcCalls[0][0], "create_own_club");
  assertEquals(ok.rpcCalls[0][1].p_anaf_checked_name, null);
  const cases: [Record<string, unknown> | null, Record<string, unknown> | null, CreateOwnClubFailure][] = [
    [null, null, "PROFILE_NOT_FOUND"],
    [{ ...coach, enabled: false }, null, "PROFILE_DISABLED"],
    [{ ...coach, deleted_at: "2026-12-01T00:00:00Z" }, null, "PROFILE_DISABLED"],
    [{ ...coach, role: "CLUB" }, null, "ROLE_NOT_ELIGIBLE"],
    [{ ...coach, role: "PARENT" }, null, "ROLE_NOT_ELIGIBLE"],
    [coach, { id: "club-1" }, "CLUB_ALREADY_OWNED"],
  ];
  for (const [profile, club, code] of cases) {
    const state = client(profile, club, { data: null, error: null });
    assertEquals(await createOwnClubDependencies(state.fake, anaf).checkEligibility(userId), code);
  }
  const refused = client(coach, null, { data: null, error: { message: "CLUB_ALREADY_OWNED" } });
  assertEquals(await createOwnClubDependencies(refused.fake, anaf).createOwnClub(record), {
    error: "CLUB_ALREADY_OWNED",
  });
  const empty = client(coach, null, { data: {}, error: null });
  assertEquals(await createOwnClubDependencies(empty.fake, anaf).createOwnClub(record), {
    error: "SERVER_ERROR",
  });
});

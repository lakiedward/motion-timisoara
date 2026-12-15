import {
  type ManagedCoachDependencies,
  managedCoachHandler,
  parseManagedCoach,
} from "./contract.ts";

const callerId = "00000000-0000-0000-0000-000000000001";
const userId = "00000000-0000-0000-0000-000000000002";
const coachProfileId = "00000000-0000-0000-0000-000000000003";
const clubId = "00000000-0000-0000-0000-000000000004";
const otherClubId = "00000000-0000-0000-0000-000000000005";
const payload = { name: "Coach Test", email: "coach@local.test" };

function assert(value: unknown, message = "Assertion failed"): asserts value {
  if (!value) throw new Error(message);
}

function post(body: unknown) {
  return new Request("https://local.test/create-managed-coach", {
    method: "POST",
    headers: { Authorization: "Bearer validated-token" },
    body: JSON.stringify(body),
  });
}

function fixture(role: string, ownedClub: string | null = clubId) {
  const calls: string[] = [];
  const record = (step: string) => {
    calls.push(step);
    return Promise.resolve();
  };
  const dependencies: ManagedCoachDependencies = {
    getCaller: () => Promise.resolve({ id: callerId, role }),
    findOwnedClub: (id) => {
      assert(id === callerId);
      calls.push("owned-club");
      return Promise.resolve(ownedClub);
    },
    clubExists: () => {
      calls.push("target-club");
      return Promise.resolve(true);
    },
    clubHasCoachRoom: (id) => {
      calls.push(`capacity:${id}`);
      return Promise.resolve(true);
    },
    createUser: () => {
      calls.push("create");
      return Promise.resolve({ id: userId });
    },
    setCoachRole: () => record("role"),
    createCoachProfile: () => {
      calls.push("profile");
      return Promise.resolve(coachProfileId);
    },
    addSports: () => record("sports"),
    addToClub: (_profile, target) => record(`roster:${target}`),
    verifyCreatedCoach: () => {
      calls.push("verify");
      return Promise.resolve(true);
    },
    deleteCreatedUser: () => record("cleanup"),
  };
  return { calls, handler: managedCoachHandler(dependencies) };
}

Deno.test("the acting subject is optional and strictly validated", () => {
  assert(!("as" in (parseManagedCoach(payload) ?? {})));
  assert(parseManagedCoach({ ...payload, as: "club" })?.as === "club");
  assert(parseManagedCoach({ ...payload, as: "coach" })?.as === "coach");
  for (const as of ["CLUB", "admin", "", null, 1]) {
    assert(parseManagedCoach({ ...payload, as }) === null);
  }
});

Deno.test("a CLUB keeps its owned roster by default and with as club", async () => {
  for (const body of [payload, { ...payload, as: "club" }]) {
    const state = fixture("CLUB");
    const response = await state.handler(post(body));
    assert(response.status === 200 && (await response.json()).clubId === clubId);
    assert(state.calls.includes(`roster:${clubId}`));
  }
});

Deno.test("a COACH owner acting as club adds the coach to his owned club only", async () => {
  const state = fixture("COACH");
  const response = await state.handler(post({
    ...payload,
    as: "club",
    clubId: otherClubId,
  }));
  assert(response.status === 200 && (await response.json()).clubId === clubId);
  assert(
    state.calls.join(",") ===
      `owned-club,capacity:${clubId},create,role,profile,roster:${clubId},verify`,
  );
});

Deno.test("a COACH without as club, or owning no club, creates nothing", async () => {
  for (const body of [payload, { ...payload, as: "coach" }]) {
    const state = fixture("COACH");
    assert((await state.handler(post(body))).status === 403);
    assert(state.calls.length === 0);
  }
  const member = fixture("COACH", null);
  const response = await member.handler(post({ ...payload, as: "club" }));
  const body = await response.json();
  assert(response.status === 403 && body.code === "CLUB_NOT_OWNED");
  assert(!member.calls.includes("create"));
});

Deno.test("a CLUB cannot act as coach and an invalid subject is a 400", async () => {
  const club = fixture("CLUB");
  const response = await club.handler(post({ ...payload, as: "coach" }));
  const body = await response.json();
  assert(response.status === 403 && body.code === "CLUB_CANNOT_ACT_AS_COACH");
  assert(club.calls.length === 0);
  for (const role of ["CLUB", "COACH"]) {
    const state = fixture(role);
    const invalid = await state.handler(post({ ...payload, as: "owner" }));
    assert(invalid.status === 400 && state.calls.length === 0);
  }
});

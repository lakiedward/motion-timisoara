import { assertEquals } from "https://deno.land/std@0.177.0/testing/asserts.ts";
import {
  type StripeConnectApi,
  type StripeConnectCaller,
  type StripeConnectDb,
  stripeConnectHandler,
} from "./contract.ts";

const userId = "user-1";
type Row = Record<string, unknown>;

function setup(
  caller: StripeConnectCaller,
  rows: { coach_profiles?: Row | null; clubs?: Row | null } = {},
) {
  const reads: string[] = [];
  const updates: [string, Row, string][] = [];
  const stripeCalls: [string, unknown][] = [];
  const tables: Record<string, Row | null> = {
    coach_profiles: rows.coach_profiles === undefined
      ? { id: "coach-profile", stripe_account_id: "acct_coach" }
      : rows.coach_profiles,
    clubs: rows.clubs === undefined
      ? { id: "club-1", name: "Club", email: "club@local.test", stripe_account_id: "acct_club" }
      : rows.clubs,
  };
  const db: StripeConnectDb = {
    from: (table) => ({
      select: () => ({
        eq: (column, value) => ({
          maybeSingle: () => {
            reads.push(`${table}.${column}=${value}`);
            return Promise.resolve({ data: tables[table] ?? null, error: null });
          },
        }),
      }),
      update: (values) => ({
        eq: (_column, value) => {
          updates.push([table, values, value]);
          return Promise.resolve({ error: null });
        },
      }),
    }),
  };
  const stripe: StripeConnectApi = {
    accounts: {
      create: (params) => {
        stripeCalls.push(["create", params]);
        return Promise.resolve({ id: "acct_new" });
      },
      retrieve: (id) => {
        stripeCalls.push(["retrieve", id]);
        return Promise.resolve({
          id,
          charges_enabled: true,
          payouts_enabled: true,
          settings: { payouts: { schedule: { interval: "weekly", weekly_anchor: "monday" } } },
        });
      },
      update: (id, params) => {
        stripeCalls.push(["update", [id, params]]);
        return Promise.resolve({});
      },
      createLoginLink: (id) => {
        stripeCalls.push(["login", id]);
        return Promise.resolve({ url: `https://dashboard.test/${id}` });
      },
    },
    accountLinks: {
      create: (params) => {
        stripeCalls.push(["link", params]);
        return Promise.resolve({ url: "https://connect.test/onboarding" });
      },
    },
  };
  let configured = true;
  const handler = stripeConnectHandler({
    getUser: () => Promise.resolve({ id: userId, email: "user@local.test" }),
    getCaller: () => Promise.resolve(caller),
    db,
    getStripe: () => {
      if (!configured) throw new Error("Stripe is not configured");
      return stripe;
    },
    frontendUrl: "https://motionromania.ro",
  });
  return {
    handler,
    reads,
    updates,
    stripeCalls,
    unconfigure: () => {
      configured = false;
    },
  };
}

function post(body: unknown) {
  return new Request("https://local.test/stripe-connect", {
    method: "POST",
    body: typeof body === "string" ? body : JSON.stringify(body),
  });
}

const club = { role: "CLUB", active: true };
const coach = { role: "COACH", active: true };

Deno.test("CLUB default keeps the club account, its return paths and its status", async () => {
  const state = setup(club);
  const link = await state.handler(post({ action: "onboarding-link" }));
  assertEquals(link.status, 200);
  assertEquals(state.stripeCalls[0], ["link", {
    account: "acct_club",
    refresh_url: "https://motionromania.ro/club/stripe/onboarding/refresh",
    return_url: "https://motionromania.ro/club/stripe/onboarding/complete",
    type: "account_onboarding",
  }]);
  const status = await state.handler(post({ action: "refresh-status", as: "club" }));
  assertEquals(await status.json(), {
    hasAccount: true,
    onboardingComplete: true,
    chargesEnabled: true,
    payoutsEnabled: true,
    requiresAction: false,
    accountId: "acct_club",
  });
  assertEquals(state.reads, ["clubs.owner_user_id=user-1", "clubs.owner_user_id=user-1"]);
  assertEquals(state.updates[0][0], "clubs");
});

Deno.test("CLUB without a club keeps today's answers", async () => {
  const state = setup(club, { clubs: null });
  assertEquals((await state.handler(post({ action: "create-account" }))).status, 404);
  assertEquals((await state.handler(post({ action: "onboarding-link" }))).status, 400);
  assertEquals((await state.handler(post({ action: "dashboard-link" }))).status, 400);
  const status = await state.handler(post({ action: "refresh-status" }));
  assertEquals((await status.json()).hasAccount, false);
  assertEquals(state.stripeCalls, []);
});

Deno.test("COACH default keeps the coach account and the coach return paths", async () => {
  const state = setup(coach);
  await state.handler(post({ action: "onboarding-link" }));
  assertEquals(state.reads, ["coach_profiles.user_id=user-1"]);
  assertEquals(
    (state.stripeCalls[0][1] as Row).return_url,
    "https://motionromania.ro/stripe/onboarding/complete",
  );
  const explicit = setup(coach);
  await explicit.handler(post({ action: "dashboard-link", as: "coach" }));
  assertEquals(explicit.stripeCalls, [["login", "acct_coach"]]);
});

Deno.test("a COACH owner acting as club uses the club account found by ownership", async () => {
  const state = setup(coach);
  const response = await state.handler(post({ action: "dashboard-link", as: "club", clubId: "other-club" }));
  assertEquals(response.status, 200);
  assertEquals(state.reads, ["clubs.owner_user_id=user-1"]);
  assertEquals(state.stripeCalls, [["login", "acct_club"]]);
  const link = setup(coach);
  await link.handler(post({ action: "onboarding-link", as: "club" }));
  assertEquals(
    (link.stripeCalls[0][1] as Row).refresh_url,
    "https://motionromania.ro/club/stripe/onboarding/refresh",
  );
});

Deno.test("a coach-owned club gets its company Express account only when onboarding starts", async () => {
  const state = setup(coach, {
    clubs: { id: "club-1", name: "Triatlon Team", email: null, stripe_account_id: null },
  });
  const status = await state.handler(post({ action: "refresh-status", as: "club" }));
  assertEquals((await status.json()).hasAccount, false);
  assertEquals(state.stripeCalls, []);
  const created = await state.handler(post({ action: "create-account", as: "club" }));
  assertEquals(await created.json(), { accountId: "acct_new" });
  const params = state.stripeCalls[0][1] as Row;
  assertEquals(params.business_type, "company");
  assertEquals(params.email, "user@local.test");
  assertEquals(params.business_profile, { name: "Triatlon Team" });
  assertEquals(params.metadata, { club_id: "club-1", platform: "triathlon-team", account_type: "club" });
  assertEquals(state.updates, [["clubs", {
    stripe_account_id: "acct_new",
    stripe_onboarding_complete: false,
    stripe_charges_enabled: false,
    stripe_payouts_enabled: false,
  }, "club-1"]]);
});

Deno.test("a COACH without an owned club cannot act as club", async () => {
  for (const action of ["create-account", "onboarding-link", "dashboard-link", "refresh-status"]) {
    const state = setup(coach, { clubs: null });
    const response = await state.handler(post({ action, as: "club" }));
    assertEquals(response.status, 403);
    assertEquals((await response.json()).code, "CLUB_NOT_OWNED");
    assertEquals(state.stripeCalls, []);
    assertEquals(state.updates, []);
  }
  const inactive = setup({ role: "COACH", active: false });
  assertEquals((await inactive.handler(post({ action: "refresh-status", as: "club" }))).status, 403);
  assertEquals(inactive.reads, []);
});

Deno.test("a CLUB account cannot act as coach", async () => {
  const state = setup(club);
  const response = await state.handler(post({ action: "create-account", as: "coach" }));
  assertEquals(response.status, 403);
  assertEquals(state.reads, []);
  assertEquals(state.stripeCalls, []);
});

Deno.test("an invalid acting subject is refused before Stripe is touched", async () => {
  for (const as of ["CLUB", "admin", "", 1, null, ["club"]]) {
    const state = setup(coach);
    const response = await state.handler(post({ action: "refresh-status", as }));
    assertEquals(response.status, 400);
    assertEquals((await response.json()).code, "INVALID_REQUEST");
    assertEquals(state.reads, []);
  }
});

Deno.test("other roles, unknown actions, bad bodies and missing keys", async () => {
  for (const role of ["PARENT", "ADMIN", null]) {
    const state = setup({ role, active: true });
    assertEquals((await state.handler(post({ action: "create-account", as: "club" }))).status, 403);
    assertEquals(state.reads, []);
  }
  const state = setup(coach);
  assertEquals((await state.handler(post({ action: "delete-account" }))).status, 400);
  assertEquals((await state.handler(post("{"))).status, 400);
  assertEquals((await state.handler(new Request("https://local.test"))).status, 405);
  state.unconfigure();
  const off = await state.handler(post({ action: "refresh-status" }));
  assertEquals(off.status, 503);
  assertEquals((await off.json()).code, "stripe_not_configured");
});

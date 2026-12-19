import type { EnrollmentServices } from "./_shared/enrollment-pricing.ts";
import {
  ageAtRegistration,
  quoteCompetitionRegistration,
  validCompetitionSelection,
} from "./_shared/competition-registration.ts";
import { createCompetitionRegistrationHandler } from "./create-competition-registration/handler.ts";
import { validateCompetitionRegistrationHandler } from "./validate-competition-registration/handler.ts";
import { withCors } from "./_shared/cors.ts";
import { TERMS_SHA256, TERMS_VERSION } from "./_shared/terms-version.ts";

type Row = Record<string, unknown>;

function equal(actual: unknown, expected: unknown) {
  if (JSON.stringify(actual) !== JSON.stringify(expected)) {
    throw new Error(`${JSON.stringify(actual)} != ${JSON.stringify(expected)}`);
  }
}

function fixture(priceBani = 12000, allowCash = true) {
  const rows: Record<string, Row[]> = {
    competitions: [
      {
        id: "competition",
        start_at: "2099-06-01T08:00:00Z",
        registration_deadline_at: "2099-05-31T08:00:00Z",
        allow_cash: allowCash,
      },
    ],
    children: [
      {
        id: "child",
        name: "Copil",
        parent_id: "parent",
        birth_date: "2018-09-22",
      },
    ],
    competition_age_categories: [
      {
        id: "category",
        competition_id: "competition",
        route_id: "route",
        age_from: 0,
        age_to: 100,
        price_bani: priceBani,
      },
    ],
    competition_routes: [
      {
        id: "route",
        competition_id: "competition",
        gpx_storage_path: "competition/route.gpx",
      },
    ],
    enrollments: [],
    clubs: [],
    coach_profiles: [],
  };
  const rpcCalls: { name: string; args: Row }[] = [];
  const access = { accepts: true, checks: [] as Row[] };
  const storagePaths = new Set(["competition/route.gpx"]);
  const db = {
    storage: {
      from(bucket: string) {
        if (bucket !== "competition-routes") throw new Error("wrong bucket");
        return {
          info(path: string) {
            return Promise.resolve(
              storagePaths.has(path)
                ? { data: { name: path }, error: null }
                : { data: null, error: { statusCode: "404" } },
            );
          },
        };
      },
    },
    from(table: string) {
      const filters: ((row: Row) => boolean)[] = [];
      return {
        select() {
          return this;
        },
        eq(column: string, value: unknown) {
          filters.push((row) => row[column] === value);
          return this;
        },
        in(column: string, values: unknown[]) {
          filters.push((row) => values.includes(row[column]));
          return this;
        },
        then<T>(resolve: (value: { data: Row[]; error: null }) => T) {
          return Promise.resolve(
            resolve({
              data: rows[table].filter((row) =>
                filters.every((filter) => filter(row))
              ),
              error: null,
            }),
          );
        },
        single() {
          const data =
            rows[table].filter((row) =>
              filters.every((filter) => filter(row))
            )[0] ?? null;
          return Promise.resolve({
            data,
            error: data ? null : { message: "not found" },
          });
        },
      };
    },
    rpc(name: string, args: Row) {
      if (name === "enrollment_offer_club_approved") return Promise.resolve({ data: true, error: null });
      if (name === "enrollment_offer_has_access") {
        access.checks.push(args);
        return Promise.resolve({ data: access.accepts, error: null });
      }
      rpcCalls.push({ name, args });
      return Promise.resolve({
        data: {
          enrollmentId: "enrollment",
          enrollmentIds: ["enrollment"],
          createdEnrollmentIds: ["enrollment"],
          prices: [{ childId: "child", amount: priceBani, currency: "RON" }],
          requiresPaymentIntent: args.p_method === "CARD" && priceBani > 0,
        },
        error: null,
      });
    },
  } as unknown as EnrollmentServices["db"];
  const services: EnrollmentServices = {
    db,
    getUser: () => Promise.resolve({ id: "parent" }),
    getUserRole: () => Promise.resolve("PARENT"),
  };
  const request = (body: Row) =>
    new Request("http://local/competition", {
      method: "POST",
      body: JSON.stringify(body),
    });
  const selection = {
    competitionId: "competition",
    selections: [{ childId: "child", categoryId: "category" }],
  };
  return { rows, db, services, rpcCalls, request, selection, storagePaths, access };
}

Deno.test(
  "age eligibility uses the registration date in Europe/Bucharest",
  () => {
    equal(ageAtRegistration("2018-09-22", new Date("2026-09-21T20:59:59Z")), 7);
    equal(ageAtRegistration("2018-09-22", new Date("2026-09-21T21:00:00Z")), 8);
    equal(
      ageAtRegistration("2008-09-23", new Date("2026-09-22T20:59:59Z")),
      17,
    );
    equal(
      ageAtRegistration("2008-09-23", new Date("2026-09-22T21:00:00Z")),
      18,
    );
  },
);

Deno.test(
  "self selection requires a real birth date, one self entry and no supplied adult identity",
  () => {
    equal(
      validCompetitionSelection([{
        selfBirthDate: "1985-05-10",
        categoryId: "adult",
      }]),
      true,
    );
    for (
      const selection of [
        [{ selfBirthDate: "2026-02-31", categoryId: "adult" }],
        [{
          selfBirthDate: "1985-05-10",
          childId: "child",
          categoryId: "adult",
        }],
        [{
          selfBirthDate: "1985-05-10",
          adultProfileId: "other",
          categoryId: "adult",
        }],
        [{ selfBirthDate: "1985-05-10", categoryId: "adult" }, {
          selfBirthDate: "1980-01-01",
          categoryId: "adult",
        }],
        [{ childId: "child", categoryId: "first" }, {
          childId: "child",
          categoryId: "second",
        }],
      ]
    ) {
      equal(validCompetitionSelection(selection), false);
    }
  },
);

Deno.test(
  "authenticated non-parent can quote and create a self registration with identity bound to session",
  async () => {
    const context = fixture();
    context.services.getUserRole = () => Promise.resolve("COACH");
    context.rows.competition_age_categories[0].age_from = 18;
    const selfSelection = {
      competitionId: "competition",
      selections: [{ selfBirthDate: "1985-05-10", categoryId: "category" }],
    };
    const validation = await withCors(
      validateCompetitionRegistrationHandler(context.services),
    )(
      context.request(selfSelection),
    );
    equal(validation.status, 200);
    const quote = await validation.json();
    equal(quote.results[0].participantKey, "self");
    equal(quote.results[0].adultProfileId, "parent");
    equal(quote.results[0].adultBirthDate, "1985-05-10");
    equal(quote.results[0].eligible, true);
    equal(quote.results[0].pricingSnapshot.childId, null);
    equal(quote.results[0].pricingSnapshot.adultProfileId, "parent");
    const response = await withCors(
      createCompetitionRegistrationHandler(context.services),
    )(
      context.request({
        ...selfSelection,
        paymentMethod: "CARD",
        priceVersions: { self: quote.results[0].priceVersion },
        acceptance: { termsVersion: TERMS_VERSION },
      }),
    );
    equal(response.status, 200);
    equal(context.rpcCalls.length, 1);
    const saved = (context.rpcCalls[0].args.p_quotes as Row[])[0];
    equal(saved.childId, undefined);
    equal(saved.adultProfileId, "parent");
    equal(saved.adultBirthDate, "1985-05-10");
    const childResponse = await withCors(
      validateCompetitionRegistrationHandler(context.services),
    )(
      context.request(context.selection),
    );
    equal(childResponse.status, 403);
  },
);

Deno.test(
  "underage and duplicate adult entries cannot be registered",
  async () => {
    const context = fixture();
    const selfSelection = [{
      selfBirthDate: "2015-01-01",
      categoryId: "category",
    }];
    let quote = await quoteCompetitionRegistration(
      context.db,
      "parent",
      "competition",
      selfSelection,
    );
    equal(quote.results[0].eligible, false);
    equal(quote.results[0].reason?.includes("18 ani"), true);
    context.rows.enrollments.push({
      id: "adult-existing",
      kind: "COMPETITION",
      entity_id: "competition",
      child_id: null,
      adult_profile_id: "parent",
      status: "PENDING",
    });
    quote = await quoteCompetitionRegistration(
      context.db,
      "parent",
      "competition",
      [
        { selfBirthDate: "1985-05-10", categoryId: "category" },
      ],
    );
    equal(quote.results[0].eligible, false);
    equal(quote.results[0].reason?.includes("deja o înscriere"), true);
  },
);

Deno.test(
  "validation returns a server-priced category and V2 quote",
  async () => {
    const context = fixture();
    const response = await withCors(
      validateCompetitionRegistrationHandler(context.services),
    )(context.request(context.selection));
    equal(response.status, 200);
    const body = await response.json();
    equal(body.allowCash, true);
    equal(body.results[0].eligible, true);
    equal(body.results[0].amount, 12000);
    equal(body.results[0].pricingSnapshot.schemaVersion, 2);
    equal(body.results[0].pricingSnapshot.categoryId, "category");
    equal(body.results[0].pricingSnapshot.routeId, "route");
    equal(
      body.results[0].pricingSnapshot.gpxStoragePath,
      "competition/route.gpx",
    );
    equal(
      body.results[0].priceVersion,
      body.results[0].pricingSnapshot.priceVersion,
    );
  },
);

Deno.test(
  "creation submits frozen category quotes to one atomic RPC",
  async () => {
    const context = fixture();
    const quote = await quoteCompetitionRegistration(
      context.db,
      "parent",
      "competition",
      context.selection.selections,
    );
    const response = await withCors(
      createCompetitionRegistrationHandler(context.services),
    )(
      context.request({
        ...context.selection,
        paymentMethod: "CARD",
        priceVersions: { child: quote.results[0].priceVersion },
        acceptance: { termsVersion: TERMS_VERSION },
      }),
    );
    equal(response.status, 200);
    equal((await response.json()).enrollmentIds, ["enrollment"]);
    equal(context.rpcCalls.length, 1);
    equal(context.rpcCalls[0].name, "save_competition_registration_with_acceptance");
    equal(context.rpcCalls[0].args.p_acceptance, {
      termsVersion: TERMS_VERSION,
      termsSha256: TERMS_SHA256,
      clientTermsVersion: TERMS_VERSION,
    });
    equal(context.rpcCalls[0].args.p_parent_id, "parent");
    equal(context.rpcCalls[0].args.p_method, "CARD");
    const saved = (context.rpcCalls[0].args.p_quotes as Row[])[0];
    equal(saved.categoryId, "category");
    equal((saved.snapshot as Row).routeId, "route");
    equal(saved.amount, 12000);
  },
);

Deno.test(
  "free registration bypasses cash restrictions and never asks for Stripe",
  async () => {
    const context = fixture(0, false);
    const quote = await quoteCompetitionRegistration(
      context.db,
      "parent",
      "competition",
      context.selection.selections,
    );
    const response = await withCors(
      createCompetitionRegistrationHandler(context.services),
    )(
      context.request({
        ...context.selection,
        paymentMethod: "CASH",
        priceVersions: { child: quote.results[0].priceVersion },
        acceptance: { termsVersion: TERMS_VERSION },
      }),
    );
    equal(response.status, 200);
    equal((await response.json()).requiresPaymentIntent, false);
    equal(context.rpcCalls[0].args.p_method, "CARD");
  },
);

Deno.test(
  "stale price and disallowed cash fail before registration writes",
  async () => {
    const context = fixture(12000, false);
    const handler = withCors(
      createCompetitionRegistrationHandler(context.services),
    );
    const stale = await handler(
      context.request({
        ...context.selection,
        paymentMethod: "CARD",
        priceVersions: { child: "stale" },
        acceptance: { termsVersion: TERMS_VERSION },
      }),
    );
    equal(stale.status, 409);
    equal((await stale.json()).code, "PRICE_CHANGED");
    const quote = await quoteCompetitionRegistration(
      context.db,
      "parent",
      "competition",
      context.selection.selections,
    );
    const cash = await handler(
      context.request({
        ...context.selection,
        paymentMethod: "CASH",
        priceVersions: { child: quote.results[0].priceVersion },
        acceptance: { termsVersion: TERMS_VERSION },
      }),
    );
    equal(cash.status, 409);
    equal(context.rpcCalls.length, 0);
  },
);

Deno.test(
  "card registration is not saved when its club cannot receive Stripe payments",
  async () => {
    const context = fixture();
    context.rows.competitions[0].club_id = "club";
    context.rows.competitions[0].coach_id = null;
    context.rows.clubs.push({
      id: "club",
      stripe_account_id: null,
      stripe_onboarding_complete: false,
      stripe_charges_enabled: false,
      stripe_payouts_enabled: false,
    });
    const quote = await quoteCompetitionRegistration(
      context.db,
      "parent",
      "competition",
      context.selection.selections,
    );
    const response = await withCors(
      createCompetitionRegistrationHandler(context.services),
    )(
      context.request({
        ...context.selection,
        paymentMethod: "CARD",
        priceVersions: { child: quote.results[0].priceVersion },
        acceptance: { termsVersion: TERMS_VERSION },
      }),
    );
    equal(response.status, 409);
    equal(context.rpcCalls.length, 0);
  },
);

Deno.test(
  "foreign, ineligible and already registered children cannot be submitted",
  async () => {
    const context = fixture();
    context.rows.children[0].parent_id = "other";
    const foreign = (
      await quoteCompetitionRegistration(
        context.db,
        "parent",
        "competition",
        context.selection.selections,
      )
    ).results[0];
    equal(foreign.eligible, false);
    equal(foreign.name, "—");
    context.rows.children[0].parent_id = "parent";
    context.rows.competition_age_categories[0].age_to = 1;
    equal(
      (
        await quoteCompetitionRegistration(
          context.db,
          "parent",
          "competition",
          context.selection.selections,
        )
      ).results[0].eligible,
      false,
    );
    context.rows.competition_age_categories[0].age_to = 100;
    context.rows.enrollments.push({
      id: "existing",
      kind: "COMPETITION",
      entity_id: "competition",
      child_id: "child",
      status: "PENDING",
    });
    const response = await withCors(
      createCompetitionRegistrationHandler(context.services),
    )(
      context.request({
        ...context.selection,
        paymentMethod: "CARD",
        priceVersions: {},
        acceptance: { termsVersion: TERMS_VERSION },
      }),
    );
    equal(response.status, 409);
    equal(context.rpcCalls.length, 0);
  },
);

Deno.test(
  "a replaced or removed GPX changes the quote and a route without GPX stays eligible",
  async () => {
    const context = fixture();
    const before = await quoteCompetitionRegistration(
      context.db,
      "parent",
      "competition",
      context.selection.selections,
    );
    context.rows.competition_routes[0].gpx_storage_path =
      "competition/replaced.gpx";
    context.storagePaths.add("competition/replaced.gpx");
    const after = await quoteCompetitionRegistration(
      context.db,
      "parent",
      "competition",
      context.selection.selections,
    );
    equal(
      before.results[0].priceVersion === after.results[0].priceVersion,
      false,
    );
    context.rows.competition_routes[0].gpx_storage_path = null;
    const withoutGpx = await quoteCompetitionRegistration(
      context.db,
      "parent",
      "competition",
      context.selection.selections,
    );
    equal(withoutGpx.results[0].eligible, true);
    equal(withoutGpx.results[0].pricingSnapshot?.gpxStoragePath, null);
    equal(
      withoutGpx.results[0].priceVersion === before.results[0].priceVersion,
      false,
    );
  },
);

Deno.test(
  "a route whose GPX object is missing cannot issue an eligible quote",
  async () => {
    const context = fixture();
    context.storagePaths.clear();
    const quote = await quoteCompetitionRegistration(
      context.db,
      "parent",
      "competition",
      context.selection.selections,
    );
    equal(quote.results[0].eligible, false);
  },
);

Deno.test(
  "a closed competition cannot issue a new registration quote",
  async () => {
    const context = fixture();
    let status = 0;
    try {
      await quoteCompetitionRegistration(
        context.db,
        "parent",
        "competition",
        context.selection.selections,
        new Date("2099-05-31T08:00:01Z"),
      );
    } catch (error) {
      if (error instanceof Response) status = error.status;
      else throw error;
    }
    equal(status, 409);
    context.rows.competitions[0].registration_deadline_at =
      "2099-06-01T08:00:00Z";
    status = 0;
    try {
      await quoteCompetitionRegistration(
        context.db,
        "parent",
        "competition",
        context.selection.selections,
        new Date("2099-06-01T08:00:00Z"),
      );
    } catch (error) {
      if (error instanceof Response) status = error.status;
      else throw error;
    }
    equal(status, 409);
  },
);

Deno.test(
  "a competition whose organizer has no subscription access refuses quotes and registrations with 409",
  async () => {
    const context = fixture();
    context.access.accepts = false;
    const validation = await withCors(
      validateCompetitionRegistrationHandler(context.services),
    )(context.request(context.selection));
    equal(validation.status, 409);
    equal((await validation.json()).code, "SUBSCRIPTION_INACTIVE");
    const response = await withCors(
      createCompetitionRegistrationHandler(context.services),
    )(context.request({ ...context.selection, paymentMethod: "CASH" }));
    equal(response.status, 409);
    const body = await response.json();
    equal(body.code, "SUBSCRIPTION_INACTIVE");
    equal(body.error, "Această ofertă nu primește înscrieri momentan.");
    equal(context.rpcCalls.length, 0);
    equal(context.access.checks[0], {
      p_kind: "COMPETITION",
      p_entity_id: "competition",
    });
  },
);

Deno.test(
  "a registration without the version of the accepted terms is not saved",
  async () => {
    const context = fixture();
    const quote = await quoteCompetitionRegistration(
      context.db,
      "parent",
      "competition",
      context.selection.selections,
    );
    for (const acceptance of [undefined, null, {}, { termsVersion: "1.0" }]) {
      const response = await withCors(
        createCompetitionRegistrationHandler(context.services),
      )(
        context.request({
          ...context.selection,
          paymentMethod: "CARD",
          priceVersions: { child: quote.results[0].priceVersion },
          acceptance,
        }),
      );
      equal(response.status, 409);
      equal((await response.json()).code, "TERMS_CHANGED");
    }
    equal(context.rpcCalls.length, 0);
  },
);

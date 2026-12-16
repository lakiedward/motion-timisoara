import { CARD_UNAVAILABLE, cardRecipientRefusal, paymentRecipient } from "./payment-recipient.ts";

type Row = Record<string, unknown>;

function equal(actual: unknown, expected: unknown) {
  if (JSON.stringify(actual) !== JSON.stringify(expected)) {
    throw new Error(`${JSON.stringify(actual)} != ${JSON.stringify(expected)}`);
  }
}

const READY = {
  stripe_onboarding_complete: true,
  stripe_charges_enabled: true,
  stripe_payouts_enabled: true,
};

function database(tables: Record<string, Row[]>) {
  return {
    from(table: string) {
      const filters: [string, unknown][] = [];
      const query = {
        select: () => query,
        eq: (column: string, value: unknown) => {
          filters.push([column, value]);
          return query;
        },
        single: () => {
          const rows = (tables[table] ?? []).filter((row) =>
            filters.every(([column, value]) => row[column] === value)
          );
          return Promise.resolve(
            rows.length === 1
              ? { data: rows[0], error: null }
              : { data: null, error: { message: "Expected one row" } },
          );
        },
      };
      return query;
    },
  } as unknown as Parameters<typeof paymentRecipient>[0];
}

const coach = { user_id: "coach", stripe_account_id: "acct_coach", ...READY };
const club = { id: "club", stripe_account_id: "acct_club", ...READY };

async function refusedCode(db: Parameters<typeof paymentRecipient>[0], kind: string, id: string) {
  const refusal = await cardRecipientRefusal(db, kind, id);
  return refusal ? [refusal.status, (await refusal.json()).code] : null;
}

Deno.test("a club camp pays the club account and a coach camp pays the coach account", async () => {
  const db = database({
    camps: [
      { id: "club-camp", club_id: "club", coach_id: null },
      { id: "coach-camp", club_id: null, coach_id: "coach" },
    ],
    clubs: [club],
    coach_profiles: [coach],
  });
  equal(await paymentRecipient(db, { kind: "CAMP", entity_id: "club-camp" }), {
    accountId: "acct_club",
    type: "CLUB",
    coachId: null,
    clubId: "club",
  });
  equal(await paymentRecipient(db, { kind: "CAMP", entity_id: "coach-camp" }), {
    accountId: "acct_coach",
    type: "COACH",
    coachId: "coach",
    clubId: null,
  });
});

Deno.test("a camp never falls back to the platform", async () => {
  const db = database({
    camps: [
      { id: "club-camp", club_id: "club", coach_id: null },
      { id: "orphan-camp", club_id: null, coach_id: null },
    ],
    clubs: [{ ...club, stripe_payouts_enabled: false }],
    coach_profiles: [coach],
  });
  equal(await refusedCode(db, "CAMP", "club-camp"), [409, CARD_UNAVAILABLE]);
  equal(await refusedCode(db, "CAMP", "orphan-camp"), [409, CARD_UNAVAILABLE]);
  equal(await refusedCode(db, "CAMP", "missing"), [409, CARD_UNAVAILABLE]);
});

Deno.test("courses keep the chosen recipient and the connected fallback", async () => {
  const db = database({
    courses: [
      { id: "club-course", coach_id: "coach", club_id: "club", payment_recipient: "CLUB" },
      { id: "coach-course", coach_id: "coach", club_id: "club", payment_recipient: "COACH" },
    ],
    clubs: [club],
    coach_profiles: [{ ...coach, stripe_onboarding_complete: false }],
  });
  equal((await paymentRecipient(db, { kind: "COURSE", entity_id: "club-course" })).accountId, "acct_club");
  equal((await paymentRecipient(db, { kind: "COURSE", entity_id: "coach-course" })).type, "CLUB");
});

Deno.test("a course or activity whose organizers cannot receive cards is refused, not paid to the platform", async () => {
  const db = database({
    courses: [{ id: "course", coach_id: "coach", club_id: "club", payment_recipient: "CLUB" }],
    activities: [{ id: "activity", coach_id: "coach", club_id: null, payment_recipient: "COACH" }],
    clubs: [{ ...club, stripe_account_id: null }],
    coach_profiles: [{ ...coach, stripe_charges_enabled: false }],
  });
  equal(await refusedCode(db, "COURSE", "course"), [409, CARD_UNAVAILABLE]);
  equal(await refusedCode(db, "ACTIVITY", "activity"), [409, CARD_UNAVAILABLE]);
  equal(await refusedCode(db, "UNKNOWN", "x"), [409, CARD_UNAVAILABLE]);
});

Deno.test("a ready organizer yields no refusal", async () => {
  const db = database({
    activities: [{ id: "activity", coach_id: "coach", club_id: null, payment_recipient: "COACH" }],
    coach_profiles: [coach],
  });
  equal(await refusedCode(db, "ACTIVITY", "activity"), null);
});

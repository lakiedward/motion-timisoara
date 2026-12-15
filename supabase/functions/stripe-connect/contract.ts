import {
  ACTING_AS_MESSAGES,
  actingSubject,
  readActingAs,
} from "../_shared/acting-as.ts";
import { paysOutWeeklyOnMonday, WEEKLY_MONDAY_PAYOUTS } from "../_shared/stripe.ts";
import { stripeReturnBase } from "../_shared/stripe-return-url.ts";

export const STRIPE_NOT_CONFIGURED = "stripe_not_configured";

type Row = Record<string, unknown>;
type Lookup = { data: Row | null; error: unknown };

export type StripeConnectDb = {
  from(table: string): {
    select(columns: string): {
      eq(column: string, value: string): {
        maybeSingle(): PromiseLike<Lookup>;
      };
    };
    update(values: Row): {
      eq(column: string, value: string): PromiseLike<{ error: unknown }>;
    };
  };
};

type StripeAccount = {
  id: string;
  charges_enabled?: boolean | null;
  payouts_enabled?: boolean | null;
  settings?: {
    payouts?: { schedule?: { interval?: string; weekly_anchor?: string } };
  };
};

export type StripeConnectApi = {
  accounts: {
    create(params: Row): Promise<{ id: string }>;
    retrieve(id: string): Promise<StripeAccount>;
    update(id: string, params: Row): Promise<unknown>;
    createLoginLink(id: string): Promise<{ url: string }>;
  };
  accountLinks: { create(params: Row): Promise<{ url: string }> };
};

export type StripeConnectCaller = { role: string | null; active: boolean };

export type StripeConnectDependencies = {
  getUser(req: Request): Promise<{ id: string; email?: string | null }>;
  getCaller(userId: string): Promise<StripeConnectCaller>;
  db: StripeConnectDb;
  getStripe(): StripeConnectApi;
  frontendUrl?: string;
};

type Holder = {
  table: "coach_profiles" | "clubs";
  id: string;
  stripeAccountId: string | null;
  name: string | null;
  email: string | null;
};

type Subject = {
  kind: "coach" | "club";
  ownerColumn: "user_id" | "owner_user_id";
  returnPath: "/stripe" | "/club/stripe";
  missingProfile: string;
};

const ACTIONS = [
  "create-account",
  "onboarding-link",
  "dashboard-link",
  "refresh-status",
];

const COACH: Subject = {
  kind: "coach",
  ownerColumn: "user_id",
  returnPath: "/stripe",
  missingProfile: "Coach profile not found",
};

const CLUB: Subject = {
  kind: "club",
  ownerColumn: "owner_user_id",
  returnPath: "/club/stripe",
  missingProfile: "Club not found",
};

const NO_ACCOUNT_STATUS = {
  hasAccount: false,
  onboardingComplete: false,
  chargesEnabled: false,
  payoutsEnabled: false,
  requiresAction: true,
};

function jsonResponse(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

function text(value: unknown): string | null {
  return typeof value === "string" && value ? value : null;
}

async function loadHolder(
  db: StripeConnectDb,
  subject: Subject,
  userId: string,
): Promise<Holder | null> {
  const table = subject.kind === "club" ? "clubs" : "coach_profiles";
  const columns = subject.kind === "club"
    ? "id, name, email, stripe_account_id"
    : "id, stripe_account_id";
  const { data } = await db.from(table).select(columns)
    .eq(subject.ownerColumn, userId).maybeSingle();
  const id = text(data?.id);
  if (!data || !id) return null;
  return {
    table,
    id,
    stripeAccountId: text(data.stripe_account_id),
    name: text(data.name),
    email: text(data.email),
  };
}

async function ensureWeeklyPayouts(
  stripe: StripeConnectApi,
  account: StripeAccount,
) {
  if (paysOutWeeklyOnMonday(account)) return;
  try {
    await stripe.accounts.update(account.id, { settings: WEEKLY_MONDAY_PAYOUTS });
  } catch {
    console.error("Weekly payout schedule could not be set");
  }
}

async function createAccount(
  stripe: StripeConnectApi,
  db: StripeConnectDb,
  holder: Holder,
  userId: string,
  userEmail: string | null,
) {
  if (holder.stripeAccountId) {
    return jsonResponse({ accountId: holder.stripeAccountId });
  }
  const account = holder.table === "clubs"
    ? await stripe.accounts.create({
      type: "express",
      email: holder.email || userEmail,
      country: "RO",
      business_profile: { name: holder.name },
      capabilities: {
        card_payments: { requested: true },
        transfers: { requested: true },
      },
      business_type: "company",
      settings: WEEKLY_MONDAY_PAYOUTS,
      metadata: {
        club_id: holder.id,
        platform: "triathlon-team",
        account_type: "club",
      },
    })
    : await stripe.accounts.create({
      type: "express",
      email: userEmail,
      country: "RO",
      capabilities: {
        card_payments: { requested: true },
        transfers: { requested: true },
      },
      business_type: "individual",
      settings: WEEKLY_MONDAY_PAYOUTS,
      metadata: { coach_user_id: userId, platform: "triathlon-team" },
    });
  await db.from(holder.table).update({
    stripe_account_id: account.id,
    stripe_onboarding_complete: false,
    stripe_charges_enabled: false,
    stripe_payouts_enabled: false,
  }).eq("id", holder.id);
  return jsonResponse({ accountId: account.id });
}

async function refreshStatus(
  stripe: StripeConnectApi,
  db: StripeConnectDb,
  holder: Holder,
  accountId: string,
) {
  const account = await stripe.accounts.retrieve(accountId);
  await ensureWeeklyPayouts(stripe, account);
  const chargesEnabled = account.charges_enabled ?? false;
  const payoutsEnabled = account.payouts_enabled ?? false;
  const onboardingComplete = chargesEnabled && payoutsEnabled;
  await db.from(holder.table).update({
    stripe_charges_enabled: chargesEnabled,
    stripe_payouts_enabled: payoutsEnabled,
    stripe_onboarding_complete: onboardingComplete,
  }).eq("id", holder.id);
  return jsonResponse({
    hasAccount: true,
    onboardingComplete,
    chargesEnabled,
    payoutsEnabled,
    requiresAction: !onboardingComplete,
    accountId,
  });
}

export function stripeConnectHandler(deps: StripeConnectDependencies) {
  return async (req: Request): Promise<Response> => {
    if (req.method !== "POST") {
      return jsonResponse({ error: "Method not allowed" }, 405);
    }
    const user = await deps.getUser(req);
    const caller = await deps.getCaller(user.id);
    let body: unknown;
    try {
      body = await req.json();
    } catch {
      return jsonResponse({ error: "Invalid request", code: "INVALID_REQUEST" }, 400);
    }
    const input = body && typeof body === "object" && !Array.isArray(body)
      ? body as Record<string, unknown>
      : {};
    const action = input.action;
    const as = readActingAs(input.as);
    if (as === null) {
      return jsonResponse({
        error: ACTING_AS_MESSAGES.INVALID_REQUEST,
        code: "INVALID_REQUEST",
      }, 400);
    }
    const returnBase = stripeReturnBase(
      req.headers.get("origin"),
      deps.frontendUrl,
    );

    let stripe: StripeConnectApi;
    try {
      stripe = deps.getStripe();
    } catch {
      return jsonResponse({
        error: "Plățile cu cardul nu sunt încă activate pe platformă.",
        code: STRIPE_NOT_CONFIGURED,
      }, 503);
    }

    if (typeof action !== "string" || !ACTIONS.includes(action)) {
      return jsonResponse({ error: `Unknown action: ${String(action)}` }, 400);
    }

    const resolved = actingSubject(caller.role, as);
    if (resolved === "forbidden") {
      if (caller.role === "CLUB") {
        return jsonResponse({
          error: ACTING_AS_MESSAGES.CLUB_CANNOT_ACT_AS_COACH,
          code: "FORBIDDEN",
        }, 403);
      }
      return jsonResponse({
        error: action === "create-account"
          ? "Only coaches and clubs can create Stripe accounts"
          : "Not authorized",
      }, 403);
    }
    const subject = resolved === "club" ? CLUB : COACH;
    const coachOwner = resolved === "club" && caller.role === "COACH";
    if (coachOwner && !caller.active) {
      return jsonResponse({ error: "Not authorized" }, 403);
    }
    const holder = await loadHolder(deps.db, subject, user.id);
    if (!holder && coachOwner) {
      return jsonResponse({
        error: ACTING_AS_MESSAGES.CLUB_NOT_OWNED,
        code: "CLUB_NOT_OWNED",
      }, 403);
    }

    switch (action) {
      case "create-account":
        if (!holder) return jsonResponse({ error: subject.missingProfile }, 404);
        return await createAccount(
          stripe,
          deps.db,
          holder,
          user.id,
          user.email ?? null,
        );
      case "onboarding-link": {
        if (!holder?.stripeAccountId) {
          return jsonResponse({ error: "No Stripe account" }, 400);
        }
        const link = await stripe.accountLinks.create({
          account: holder.stripeAccountId,
          refresh_url: `${returnBase}${subject.returnPath}/onboarding/refresh`,
          return_url: `${returnBase}${subject.returnPath}/onboarding/complete`,
          type: "account_onboarding",
        });
        return jsonResponse({ url: link.url });
      }
      case "dashboard-link": {
        if (!holder?.stripeAccountId) {
          return jsonResponse({ error: "No Stripe account" }, 400);
        }
        const link = await stripe.accounts.createLoginLink(
          holder.stripeAccountId,
        );
        return jsonResponse({ url: link.url });
      }
      default:
        if (!holder?.stripeAccountId) return jsonResponse(NO_ACCOUNT_STATUS);
        return await refreshStatus(
          stripe,
          deps.db,
          holder,
          holder.stripeAccountId,
        );
    }
  };
}

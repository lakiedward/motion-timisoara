import type { SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2";
import { competitionPaymentRecipient } from "./competition-payment-recipient.ts";
import { enrollmentJson } from "./enrollment-pricing.ts";

export interface PaymentRecipient {
  accountId: string | null;
  type: string;
  coachId: string | null;
  clubId: string | null;
}

export const CARD_UNAVAILABLE = "CARD_UNAVAILABLE";
export const CARD_UNAVAILABLE_MESSAGE =
  "Organizatorul nu poate primi încă plăți cu cardul. Alege plata cash, dacă este disponibilă, sau contactează organizatorul.";

export function cardUnavailable(): Response {
  return enrollmentJson({ error: CARD_UNAVAILABLE_MESSAGE, code: CARD_UNAVAILABLE }, 409);
}

const READY_COLUMNS =
  "stripe_account_id, stripe_onboarding_complete, stripe_charges_enabled, stripe_payouts_enabled";

async function readyAccount(
  db: SupabaseClient,
  owner: "coach" | "club",
  id: string | null,
): Promise<string | null> {
  if (!id) return null;
  const { data } = await db
    .from(owner === "club" ? "clubs" : "coach_profiles")
    .select(READY_COLUMNS)
    .eq(owner === "club" ? "id" : "user_id", id)
    .single();
  const ready = data?.stripe_account_id && data.stripe_onboarding_complete &&
    data.stripe_charges_enabled && data.stripe_payouts_enabled;
  return ready ? data.stripe_account_id : null;
}

async function offerRecipient(
  db: SupabaseClient,
  kind: "COURSE" | "ACTIVITY",
  entityId: string,
): Promise<PaymentRecipient> {
  const { data: entity } = await db
    .from(kind === "COURSE" ? "courses" : "activities")
    .select("coach_id, club_id, payment_recipient")
    .eq("id", entityId)
    .single();
  if (!entity) throw cardUnavailable();
  const coachId: string | null = entity.coach_id ?? null;
  const clubId: string | null = entity.club_id ?? null;
  const coach = await readyAccount(db, "coach", coachId);
  const club = await readyAccount(db, "club", clubId);
  const order = entity.payment_recipient === "CLUB"
    ? [{ accountId: club, type: "CLUB" }, { accountId: coach, type: "COACH" }]
    : [{ accountId: coach, type: "COACH" }, { accountId: club, type: "CLUB" }];
  const chosen = order.find((option) => option.accountId);
  if (!chosen) throw cardUnavailable();
  return { accountId: chosen.accountId, type: chosen.type, coachId, clubId };
}

async function campRecipient(db: SupabaseClient, campId: string): Promise<PaymentRecipient> {
  const { data: camp } = await db
    .from("camps")
    .select("coach_id, club_id")
    .eq("id", campId)
    .single();
  const clubId: string | null = camp?.club_id ?? null;
  const coachId: string | null = camp?.coach_id ?? null;
  const accountId = clubId
    ? await readyAccount(db, "club", clubId)
    : await readyAccount(db, "coach", coachId);
  if (!accountId) throw cardUnavailable();
  return { accountId, type: clubId ? "CLUB" : "COACH", coachId, clubId };
}

export async function paymentRecipient(
  db: SupabaseClient,
  enrollment: { kind: string; entity_id: string },
): Promise<PaymentRecipient> {
  if (enrollment.kind === "COURSE" || enrollment.kind === "ACTIVITY") {
    return await offerRecipient(db, enrollment.kind, enrollment.entity_id);
  }
  if (enrollment.kind === "CAMP") return await campRecipient(db, enrollment.entity_id);
  if (enrollment.kind === "COMPETITION") {
    return await competitionPaymentRecipient(db, enrollment.entity_id);
  }
  throw cardUnavailable();
}

export async function cardRecipientRefusal(
  db: SupabaseClient,
  kind: string,
  entityId: string,
): Promise<Response | null> {
  try {
    await paymentRecipient(db, { kind, entity_id: entityId });
    return null;
  } catch (refusal) {
    if (refusal instanceof Response) return refusal;
    throw refusal;
  }
}

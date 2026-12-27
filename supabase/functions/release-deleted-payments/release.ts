import type Stripe from "https://esm.sh/stripe@14?target=deno";
import type { SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2";
import { applyPaymentResult } from "../_shared/payment-completion.ts";

const BATCH = 100;

type ReleaseStripe = {
  checkout: { sessions: Pick<Stripe["checkout"]["sessions"], "retrieve" | "expire"> };
  paymentIntents: Pick<Stripe["paymentIntents"], "retrieve" | "cancel">;
};

interface OpenPayment {
  id: string;
  amount: number;
  currency: string;
  gateway_txn_id: string;
}

type Outcome = "closed" | "paid" | "waiting";

async function settleSession(stripe: ReleaseStripe, id: string): Promise<{ outcome: Outcome; amount: number | null }> {
  let session = await stripe.checkout.sessions.retrieve(id);
  if (session.status === "open") session = await stripe.checkout.sessions.expire(id);
  if (session.status === "expired") return { outcome: "closed", amount: null };
  return { outcome: session.payment_status === "paid" ? "paid" : "waiting", amount: session.amount_total };
}

async function settleIntent(stripe: ReleaseStripe, id: string): Promise<{ outcome: Outcome; amount: number | null }> {
  let intent = await stripe.paymentIntents.retrieve(id);
  if (!["succeeded", "processing", "requires_capture", "canceled"].includes(intent.status)) {
    intent = await stripe.paymentIntents.cancel(id);
  }
  if (intent.status === "canceled") return { outcome: "closed", amount: null };
  return { outcome: intent.status === "succeeded" ? "paid" : "waiting", amount: intent.amount_received };
}

function missingInStripe(error: unknown) {
  return (error as { code?: string } | null)?.code === "resource_missing";
}

export async function releaseDeletedPayments(db: SupabaseClient, stripe: ReleaseStripe) {
  const { data, error } = await db.from("payments").select("id,amount,currency,gateway_txn_id")
    .not("release_requested_at", "is", null).in("status", ["PENDING", "FAILED"])
    .order("release_requested_at").limit(BATCH);
  if (error || !Array.isArray(data)) throw new Error("Payments could not be read");
  const groups = new Map<string, OpenPayment[]>();
  for (const payment of data as OpenPayment[]) {
    groups.set(payment.gateway_txn_id, [...groups.get(payment.gateway_txn_id) ?? [], payment]);
  }
  const summary = { closed: 0, paid: 0, waiting: 0, failed: 0 };
  for (const [gatewayId, payments] of groups) {
    try {
      const settle = gatewayId.startsWith("cs_") ? settleSession : settleIntent;
      const { outcome, amount } = await settle(stripe, gatewayId).catch((reason) => {
        if (missingInStripe(reason)) return { outcome: "closed" as const, amount: null };
        throw reason;
      });
      if (outcome === "closed") {
        const closed = await db.rpc("finish_payment_release", { p_gateway_id: gatewayId });
        if (closed.error) throw new Error("Payment could not be closed");
      }
      if (outcome === "paid") {
        const lines = await db.from("payments").select("amount").eq("gateway_txn_id", gatewayId);
        if (lines.error || !lines.data?.length) throw new Error("Payment lines could not be read");
        if (lines.data.reduce((sum, line) => sum + line.amount, 0) !== amount) {
          throw new Error("Paid amount does not match the payments");
        }
        for (const payment of payments) {
          await applyPaymentResult(db, {
            paymentId: payment.id,
            result: "SUCCEEDED",
            amount: payment.amount,
            currency: payment.currency,
            method: "CARD",
            gatewayId,
          });
        }
      }
      summary[outcome] += payments.length;
    } catch {
      summary.failed += payments.length;
    }
  }
  if (summary.failed) console.error(`Card payments of deleted accounts still open: ${summary.failed}`);
  return summary;
}

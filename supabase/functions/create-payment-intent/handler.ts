import type Stripe from "https://esm.sh/stripe@14?target=deno";
import type { SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2";
import { authorizedRonCharge } from "../_shared/payment-charge.ts";
import { paymentRecipient } from "../_shared/payment-recipient.ts";
import { preparePaymentIntent } from "../_shared/payment-intent.ts";
import { currentPayment } from "../_shared/payment-current.ts";
import { requireOfferClubApproved } from "../_shared/club-approval.ts";
import { stripeFeeCeiling } from "../_shared/stripe.ts";

export interface PaymentIntentServices {
  db: SupabaseClient;
  getUser: (req: Request) => Promise<{ id: string }>;
  getStripe: () => Pick<Stripe, "paymentIntents"> & Partial<Pick<Stripe, "checkout">>;
}

export function createPaymentIntentHandler({ db: supabaseAdmin, getUser, getStripe }: PaymentIntentServices) {
  return async (req: Request) => {
    if (req.method !== "POST") {
      return new Response(JSON.stringify({ error: "Method not allowed" }), {
        status: 405,
        headers: { "Content-Type": "application/json" },
      });
    }

    const user = await getUser(req);
    const { enrollmentId } = await req.json();

    const { data: payments, error: payErr } = await supabaseAdmin
      .from("payments")
      .select("*")
      .eq("enrollment_id", enrollmentId);
    const payment = payErr ? null : currentPayment(payments ?? []);
    if (!payment) {
      return new Response(
        JSON.stringify({ error: "Payment not initialized" }),
        { status: 400, headers: { "Content-Type": "application/json" } },
      );
    }
    if (payment.method !== "CARD") {
      return new Response(
        JSON.stringify({
          error: "Payment intent required only for card payments",
        }),
        { status: 400, headers: { "Content-Type": "application/json" } },
      );
    }

    const { data: enrollment } = await supabaseAdmin
      .from("enrollments")
      .select("*")
      .eq("id", enrollmentId)
      .single();
    if (!enrollment) {
      return new Response(JSON.stringify({ error: "Enrollment not found" }), {
        status: 404,
        headers: { "Content-Type": "application/json" },
      });
    }

    const amountInBani = await authorizedRonCharge(
      supabaseAdmin,
      user.id,
      enrollment,
      payment,
    );
    await requireOfferClubApproved(supabaseAdmin, enrollment.kind, enrollment.entity_id);

    const recipient = await paymentRecipient(supabaseAdmin, enrollment);
    const destinationAccountId = recipient.accountId;
    const destinationType = recipient.type;
    const { coachId, clubId } = recipient;

    const stripe = getStripe();
    const currencyLower = "ron";

    const params: any = {
      amount: amountInBani,
      currency: currencyLower,
      payment_method_types: ["card"],
      metadata: {
        enrollmentId: enrollment.id,
        paymentId: payment.id,
      },
    };

    if (destinationAccountId) {
      const feeCeiling = stripeFeeCeiling(amountInBani);
      params.application_fee_amount = feeCeiling;
      params.transfer_data = { destination: destinationAccountId };
      params.metadata.destinationType = destinationType;
      params.metadata.platformFee = feeCeiling.toString();
      params.metadata.recipientAmount = (amountInBani - feeCeiling).toString();
      if (coachId) params.metadata.coachId = coachId;
      if (destinationType === "CLUB" && clubId) {
        params.metadata.clubId = clubId;
      }
    }

    if (payment.billing_email) {
      params.receipt_email = payment.billing_email;
    }

    const prepared = await preparePaymentIntent(
      supabaseAdmin,
      stripe,
      payment,
      params,
    );

    return new Response(JSON.stringify(prepared), {
      status: 200,
      headers: { "Content-Type": "application/json" },
    });
  };
}

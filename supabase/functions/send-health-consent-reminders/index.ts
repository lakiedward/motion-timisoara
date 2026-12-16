import { serve } from "https://deno.land/std@0.177.0/http/server.ts";
import { supabaseAdmin } from "../_shared/supabase.ts";
import { enrollmentJson } from "../_shared/enrollment-pricing.ts";
import { stripeReturnBase } from "../_shared/stripe-return-url.ts";
import { emailsMode, testRecipients } from "../_shared/subscription-emails.ts";
import { SUBSCRIPTION_EMAIL_FROM } from "../_shared/subscription-email-templates.ts";
import { isServiceCaller } from "../purge-expired-media/auth.ts";
import { resendSender } from "../send-subscription-emails/resend.ts";
import { runHealthReminders } from "./run.ts";
import { supabaseReminderStore } from "./store.ts";

serve(async (req: Request) => {
  if (req.method !== "POST") return enrollmentJson({ error: "Method not allowed" }, 405);
  if (!isServiceCaller(req.headers.get("Authorization"), Deno.env.get("SUPABASE_SERVICE_ROLE_KEY"))) {
    return enrollmentJson({ error: "Forbidden" }, 403);
  }
  const apiKey = Deno.env.get("RESEND_API_KEY");
  try {
    const summary = await runHealthReminders({
      store: supabaseReminderStore(supabaseAdmin),
      sender: apiKey ? resendSender(apiKey, SUBSCRIPTION_EMAIL_FROM) : null,
      mode: emailsMode(Deno.env.get("HEALTH_REMINDER_EMAILS_MODE")),
      allowed: testRecipients(Deno.env.get("SUBSCRIPTION_EMAILS_TEST_RECIPIENTS")),
      siteUrl: stripeReturnBase(null, Deno.env.get("FRONTEND_URL")),
      now: new Date(),
    });
    return enrollmentJson(summary);
  } catch (error) {
    console.error("send-health-consent-reminders failed", error instanceof Error ? error.message : error);
    return enrollmentJson({ error: "Health consent reminders could not be processed" }, 500);
  }
});

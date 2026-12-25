import { serve } from "https://deno.land/std@0.177.0/http/server.ts";
import { supabaseAdmin } from "../_shared/supabase.ts";
import { getStripe } from "../_shared/stripe.ts";
import { enrollmentJson } from "../_shared/enrollment-pricing.ts";
import { isServiceCaller } from "../purge-expired-media/auth.ts";
import { releaseDeletedPayments } from "./release.ts";

serve(async (req: Request) => {
  if (req.method !== "POST") return enrollmentJson({ error: "Method not allowed" }, 405);
  if (!isServiceCaller(req.headers.get("Authorization"), Deno.env.get("SUPABASE_SERVICE_ROLE_KEY"))) {
    return enrollmentJson({ error: "Forbidden" }, 403);
  }
  try {
    return enrollmentJson(await releaseDeletedPayments(supabaseAdmin, getStripe()));
  } catch {
    console.error("release-deleted-payments failed");
    return enrollmentJson({ error: "Card payments could not be closed" }, 500);
  }
});

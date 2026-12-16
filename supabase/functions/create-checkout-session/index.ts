import { serve } from "https://deno.land/std@0.177.0/http/server.ts";
import { getUser, supabaseAdmin } from "../_shared/supabase.ts";
import { withCors } from "../_shared/cors.ts";
import { getStripe } from "../_shared/stripe.ts";
import { createCheckoutSessionHandler } from "./handler.ts";

serve(withCors(createCheckoutSessionHandler({
  db: supabaseAdmin,
  getUser,
  getStripe,
  frontendUrl: () => Deno.env.get("FRONTEND_URL"),
})));

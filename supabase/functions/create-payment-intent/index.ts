import { serve } from "https://deno.land/std@0.177.0/http/server.ts";
import { getUser, supabaseAdmin } from "../_shared/supabase.ts";
import { withCors } from "../_shared/cors.ts";
import { getStripe } from "../_shared/stripe.ts";
import { createPaymentIntentHandler } from "./handler.ts";

serve(withCors(createPaymentIntentHandler({ db: supabaseAdmin, getUser, getStripe })));

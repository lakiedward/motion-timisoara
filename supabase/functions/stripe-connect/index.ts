import { serve } from "https://deno.land/std@0.177.0/http/server.ts";
import { getUser, supabaseAdmin } from "../_shared/supabase.ts";
import { activeRole, type RoleRow } from "../_shared/active-role.ts";
import { withCors } from "../_shared/cors.ts";
import { getStripe } from "../_shared/stripe.ts";
import {
  type StripeConnectApi,
  type StripeConnectDb,
  stripeConnectHandler,
} from "./contract.ts";

serve(withCors(stripeConnectHandler({
  getUser,
  getCaller: async (userId) => {
    const { data } = await supabaseAdmin.from("profiles")
      .select("role,enabled,deleted_at").eq("id", userId).maybeSingle();
    const row = data as RoleRow | null;
    return { role: row?.role ?? null, active: activeRole(row) !== null };
  },
  db: supabaseAdmin as unknown as StripeConnectDb,
  getStripe: () => getStripe() as unknown as StripeConnectApi,
  frontendUrl: Deno.env.get("FRONTEND_URL"),
})));

import { withCors } from "../_shared/cors.ts";
import {
  getActiveUserRole,
  supabaseAdmin,
  supabaseForUser,
} from "../_shared/supabase.ts";
import { guidesForRole, isMotiScreen } from "../_shared/moti/catalog.ts";
import { createMotiHandler, type Reservation } from "./handler.ts";
import { isSensitiveQuestion } from "./person.ts";

const handler = createMotiHandler({
  async authenticate(req) {
    const { data, error } = await supabaseForUser(req).auth.getUser();
    return error || !data.user ? null : data.user.id;
  },
  activeRole: getActiveUserRole,
  async ownsClub(userId) {
    const { data, error } = await supabaseAdmin.from("clubs").select("id")
      .eq("owner_user_id", userId).maybeSingle();
    if (error) throw error;
    return data !== null;
  },
  isScreen: isMotiScreen,
  guidesForRole,
  looksSensitive: isSensitiveQuestion,
  config: () => ({
    enabled: Deno.env.get("MOTI_AI_ENABLED") === "true",
    apiKey: Deno.env.get("MOTI_OPENAI_API_KEY") ?? "",
    baseUrl: Deno.env.get("MOTI_OPENAI_BASE_URL") || "https://api.openai.com/v1",
  }),
  async reserve(userId, amountMicroUsd) {
    const { data, error } = await supabaseAdmin.rpc("moti_reserve", {
      p_user_id: userId,
      p_amount_micro_usd: amountMicroUsd,
    });
    if (error) throw error;
    return data as Reservation;
  },
  async settle(callId, actualMicroUsd) {
    const { error } = await supabaseAdmin.rpc("moti_settle", {
      p_call_id: callId,
      p_actual_micro_usd: actualMicroUsd,
    });
    if (error) throw error;
  },
  async keep(callId) {
    const { error } = await supabaseAdmin.rpc("moti_keep_call", {
      p_call_id: callId,
    });
    if (error) throw error;
  },
  async stopMonth(month) {
    const { error } = await supabaseAdmin.rpc("moti_stop_month", {
      p_month: month,
    });
    if (error) throw error;
  },
  fetch: (input, init) => fetch(input, init),
  log: (event) => console.log(JSON.stringify(event)),
});

Deno.serve(withCors(handler));

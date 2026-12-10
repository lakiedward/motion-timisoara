import { z } from "npm:zod@4.3.6";
import { defineTool } from "../lib/define.ts";
import { fromDb, ToolError } from "../lib/errors.ts";
import { link, panel, requireClubIfClub } from "./shared.ts";

const SUBSCRIPTION_COLUMNS =
  "plan_code, scheduled_plan_code, status, trial_end, current_period_end, cancel_at_period_end";

export const accountTools = [
  defineTool({
    name: "get_my_account",
    title: "Contul meu",
    description:
      "Arată cine e conectat (antrenor sau club), clubul, starea abonamentului și a plăților online (Stripe), cu linkuri spre site pentru ce nu se face prin asistent. Cheam-o prima.",
    input: z.object({}),
    kind: "read",
    roles: ["COACH", "CLUB"],
    run: async (_args, ctx) => {
      const clubId = requireClubIfClub(ctx);
      let subscription = ctx.db.from("subscriptions").select(SUBSCRIPTION_COLUMNS)
        .eq("subscriber_type", ctx.role);
      subscription = ctx.role === "CLUB"
        ? subscription.eq("club_id", clubId!)
        : subscription.eq("coach_user_id", ctx.userId);
      const [subRes, payRes] = await Promise.all([
        subscription.order("created_at").limit(1).maybeSingle(),
        ctx.role === "CLUB"
          ? ctx.db.from("clubs").select("id, name, city, stripe_onboarding_complete").eq("id", clubId!).maybeSingle()
          : ctx.db.from("coach_profiles").select("stripe_onboarding_complete").eq("user_id", ctx.userId).maybeSingle(),
      ]);
      if (subRes.error) throw fromDb(subRes.error);
      if (payRes.error) throw fromDb(payRes.error);
      const pay = payRes.data as { stripe_onboarding_complete?: boolean; name?: string; city?: string } | null;
      return {
        role: ctx.role,
        name: ctx.name,
        email: ctx.email,
        club: ctx.role === "CLUB" ? { id: clubId, name: pay?.name ?? null, city: pay?.city ?? null } : null,
        subscription: subRes.data ?? null,
        subscriptionLink: link(ctx, `${panel(ctx)}/abonament`),
        onlinePayments: {
          ready: pay?.stripe_onboarding_complete ?? false,
          link: link(ctx, `${panel(ctx)}/stripe`),
        },
        notAvailableHere: [
          "abonamentul și plata lui (doar pe site)",
          "activarea plăților online Stripe (doar pe site)",
          "rambursări",
          "galerii foto, atașamente și fișiere de regulament (doar pe site)",
          "concursuri (doar pe site)",
        ],
      };
    },
  }),
  defineTool({
    name: "list_sports",
    title: "Sporturi",
    description: "Lista sporturilor din Motion, cu id-ul folosit la cursuri și activități.",
    input: z.object({}),
    kind: "read",
    roles: ["COACH", "CLUB"],
    run: async (_args, ctx) => {
      const { data, error } = await ctx.db.from("sports").select("id, code, name").order("name");
      if (error) throw fromDb(error);
      return { sports: data ?? [] };
    },
  }),
  defineTool({
    name: "get_bnr_rate",
    title: "Cursul BNR",
    description: "Cursul EUR/RON al BNR de azi, în milionimi (5,0731 lei = 5073100).",
    input: z.object({}),
    kind: "read",
    roles: ["COACH", "CLUB"],
    run: async (_args, ctx) => {
      const data = await ctx.invoke("bnr-rate", {}) as { date?: string; eur_ron_millionths?: number } | null;
      if (!data?.eur_ron_millionths) throw new ToolError("Cursul BNR nu este disponibil acum.", "BNR");
      return { date: data.date ?? null, eurRonRateMicros: data.eur_ron_millionths };
    },
  }),
];

import { z } from "npm:zod@4.3.6";
import { clubClosedMessage, defineTool } from "../lib/define.ts";
import type { ToolContext } from "../context.ts";
import { fromDb, ToolError } from "../lib/errors.ts";
import { link, panel, requireClubIfClub } from "./shared.ts";

export const FREE_ACCOUNT =
  "Contul de antrenor sau club pe Motion este gratuit: nu are abonament și Motion nu emite factură pentru el.";

function approvalState(ctx: ToolContext) {
  return {
    pendingApproval: clubClosedMessage(ctx),
    ...(ctx.clubRejection
      ? {
        rejection: { kind: ctx.clubRejection.kind, reason: ctx.clubRejection.reason, rejectedAt: ctx.clubRejection.rejectedAt },
        resubmitWith: "resubmit_club",
        resubmitOnSite: link(ctx, "/club/profile"),
      }
      : {}),
  };
}

export const accountTools = [
  defineTool({
    name: "get_my_account",
    title: "Contul meu",
    description:
      "Arată cine e conectat (antrenor sau club), clubul (inclusiv dacă așteaptă aprobarea sau a fost respins, cu motivul și data) și starea plăților online (Stripe), cu linkuri spre site pentru ce nu se face prin asistent. Contul de organizator e gratuit. Cheam-o prima.",
    input: z.object({}),
    kind: "read",
    roles: ["COACH", "CLUB"],
    run: async (_args, ctx) => {
      const clubId = requireClubIfClub(ctx);
      const payRes = await (ctx.role === "CLUB"
        ? ctx.db.from("clubs").select("id, name, city, stripe_onboarding_complete").eq("id", clubId!).maybeSingle()
        : ctx.db.from("coach_profiles").select("stripe_onboarding_complete").eq("user_id", ctx.userId).maybeSingle());
      if (payRes.error) throw fromDb(payRes.error);
      const pay = payRes.data as { stripe_onboarding_complete?: boolean; name?: string; city?: string } | null;
      let ownedClub: Record<string, unknown> | undefined;
      if (ctx.ownedClubId) {
        const { data, error } = await ctx.db.from("clubs").select("id, name, approved_at")
          .eq("id", ctx.ownedClubId).maybeSingle();
        if (error) throw fromDb(error);
        const row = data as { name?: string; approved_at?: string | null } | null;
        ownedClub = {
          id: ctx.ownedClubId,
          name: row?.name ?? null,
          approved: !!row?.approved_at,
          ...(row?.approved_at ? {} : approvalState(ctx)),
          actingAs: ctx.role === "CLUB" ? "club" : "coach",
          howTo: 'Ești antrenor și deții acest club. Uneltele lucrează implicit pentru contul de antrenor; pentru club dă as: "club".',
        };
      }
      return {
        role: ctx.role,
        name: ctx.name,
        email: ctx.email,
        club: ctx.role === "CLUB"
          ? {
            id: clubId,
            name: pay?.name ?? null,
            city: pay?.city ?? null,
            approved: !ctx.clubPending,
            ...(ctx.clubPending ? approvalState(ctx) : {}),
          }
          : null,
        ...(ownedClub ? { ownedClub } : {}),
        account: FREE_ACCOUNT,
        onlinePayments: {
          ready: pay?.stripe_onboarding_complete ?? false,
          link: link(ctx, `${panel(ctx)}/stripe`),
        },
        notAvailableHere: [
          "activarea plăților online Stripe (doar pe site)",
          "rambursări",
          "atașamente la anunțuri și fișiere de regulament (doar pe site)",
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

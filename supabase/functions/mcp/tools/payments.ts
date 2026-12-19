import { z } from "npm:zod@4.3.6";
import type { ToolContext } from "../context.ts";
import { defineTool } from "../lib/define.ts";
import { fromDb, ToolError } from "../lib/errors.ts";
import { setHeroFromUrl } from "../lib/hero.ts";
import { heroUrl, id, requireClubIfClub } from "./shared.ts";

type Cancellation = Record<string, unknown> & { camp_id: string; cancelled_by: string | null };

async function organizedCampIds(ctx: ToolContext, campId?: string): Promise<Set<string>> {
  const clubId = requireClubIfClub(ctx);
  const camps = ctx.db.from("camps").select("id");
  const own = clubId ? camps.eq("club_id", clubId) : camps.eq("coach_id", ctx.userId).is("club_id", null);
  const { data, error } = await (campId ? own.eq("id", campId) : own);
  if (error) throw fromDb(error, "Nu am putut verifica taberele tale.");
  return new Set(((data ?? []) as { id: string }[]).map((camp) => camp.id));
}

function organizerView({ history: _history, deposit_terms: _terms, reason, ...row }: Cancellation) {
  return row.cancelled_by === "ORGANIZER" ? { ...row, reason } : row;
}

export const paymentTools = [
  defineTool({
    name: "list_cash_payments",
    title: "Plățile cash",
    description: "Plăți cash în subunități. PENDING până la sold, SUCCEEDED include PARTIAL (rambursare parțială). amount este totalul, collected_amount suma netă primită, balance_amount restul. Pentru deposit_amount pozitiv folosește confirm_camp_installment. deposit_paid_at indică avansul încasat.",
    input: z.object({ status: z.enum(["PENDING", "SUCCEEDED", "ALL"]).default("PENDING") }),
    kind: "read",
    roles: ["COACH", "CLUB"],
    run: async ({ status }, ctx) => {
      const { data, error } = await ctx.db.rpc("get_cash_payments");
      if (error) throw fromDb(error, "Nu am putut încărca plățile cash.");
      const rows = (data ?? []) as { status: string }[];
      const wanted = status === "SUCCEEDED" ? ["SUCCEEDED", "PARTIAL"] : [status];
      return { payments: status === "ALL" ? rows : rows.filter((r) => wanted.includes(r.status)) };
    },
  }),
  defineTool({
    name: "confirm_cash_payment",
    title: "Confirmă o plată cash",
    description: "Confirmă plata integrală în numerar fără avans (deposit_amount zero) numai după ce organizatorul confirmă explicit participantul și suma primită. Înscrierea devine plătită. Livrarea notificării nu este garantată.",
    input: z.object({ paymentId: id("plății (din list_cash_payments)") }),
    kind: "destructive",
    openWorld: true,
    roles: ["COACH", "CLUB"],
    run: async ({ paymentId }, ctx) => {
      await ctx.invoke("mark-cash-paid", { paymentId });
      return { id: paymentId, confirmed: true };
    },
  }),
  defineTool({
    name: "confirm_camp_installment",
    title: "Confirmă avansul sau restul pentru tabără",
    description: "Pentru PENDING cu deposit_amount pozitiv, cere organizatorului să confirme explicit pentru ce participant, ce sumă și ce tranșă a primit în numerar. DEPOSIT confirmă doar avansul. BALANCE se confirmă separat după primirea restului și activează înscrierea. Nu confirma automat următoarea tranșă.",
    input: z.object({
      paymentId: id("plății din list_cash_payments"),
      part: z.enum(["DEPOSIT", "BALANCE"]),
    }),
    kind: "destructive",
    openWorld: true,
    roles: ["COACH", "CLUB"],
    run: async ({ paymentId, part }, ctx) => {
      const { error } = await ctx.db.rpc("confirm_camp_installment", { p_payment_id: paymentId, p_part: part });
      if (error) throw fromDb(error, "Nu am putut confirma tranșa. Verifică plata și ordinea încasărilor.");
      return { id: paymentId, part, confirmed: true };
    },
  }),
  defineTool({
    name: "list_camp_cancellations",
    title: "Înscrieri anulate și bani de restituit",
    description: "Înscrierile anulate la taberele tale pentru care s-au încasat bani cu avans, în subunități. owed_amount pozitiv înseamnă de restituit de organizator, returned_amount sumă deja restituită, retained_amount sumă rămasă la organizator cu retained_reason motivul, undecided_amount sumă asupra căreia decide administratorul platformei. Motivul scris de participant, istoricul și condițiile acceptate rămân doar pe site.",
    input: z.object({ campId: id("taberei").optional() }),
    kind: "read",
    roles: ["COACH", "CLUB"],
    run: async ({ campId }, ctx) => {
      const own = await organizedCampIds(ctx, campId);
      const { data, error } = await ctx.db.rpc("get_camp_cancellations");
      if (error) throw fromDb(error, "Nu am putut încărca restituirile.");
      const rows = (data ?? []) as Cancellation[];
      return { cancellations: rows.filter((row) => own.has(row.camp_id)).map(organizerView) };
    },
  }),
  defineTool({
    name: "cancel_camp_enrollment",
    title: "Anulează o înscriere la tabără cu avans",
    description: "Anulează înscrierea în numele organizatorului. Locul se eliberează imediat, anularea nu se poate retrage, iar organizatorul trebuie să restituie tot ce s-a plătit. Pe o înscriere anulată deja de participant doar notează că tabăra a fost anulată după aceea: changed este fals, iar undecided arată suma asupra căreia decide administratorul. Cere confirmarea explicită a organizatorului pentru participant și motiv. Dacă participantul vrea să se retragă, anulează din contul lui. Motivul nu conține nume sau date medicale.",
    input: z.object({
      enrollmentId: id("înscrierii din list_camp_enrollments"),
      reason: z.string().trim().min(3).max(500).describe("Motivul anulării, fără nume sau date medicale"),
    }),
    kind: "destructive",
    openWorld: true,
    roles: ["COACH", "CLUB"],
    run: async ({ enrollmentId, reason }, ctx) => {
      const enrollment = await ctx.db.from("enrollments").select("entity_id")
        .eq("id", enrollmentId).eq("kind", "CAMP").maybeSingle();
      if (enrollment.error) throw fromDb(enrollment.error, "Nu am putut verifica înscrierea.");
      const campId = (enrollment.data as { entity_id: string } | null)?.entity_id;
      if (!campId || !(await organizedCampIds(ctx, campId)).has(campId)) {
        throw new ToolError("Poți anula de aici doar înscrieri la taberele pe care le organizezi.", "FORBIDDEN");
      }
      const { data, error } = await ctx.db.rpc("cancel_camp_enrollment", {
        p_enrollment_id: enrollmentId,
        p_reason: reason,
      });
      if (error) throw fromDb(error, "Nu am putut anula înscrierea.");
      return { id: enrollmentId, ...(data as Record<string, unknown>) };
    },
  }),
  defineTool({
    name: "confirm_camp_refund",
    title: "Confirmă banii restituiți",
    description: "Confirmă că organizatorul a dat înapoi în numerar suma owed_amount. Cere confirmarea explicită pentru participant și sumă, numai după ce banii au fost dați. Confirmarea nu se poate anula. confirmed fals înseamnă că era deja confirmată.",
    input: z.object({ refundId: id("restituirii (owed_refund_id din list_camp_cancellations)") }),
    kind: "destructive",
    openWorld: true,
    roles: ["COACH", "CLUB"],
    run: async ({ refundId }, ctx) => {
      const { data, error } = await ctx.db.rpc("confirm_camp_refund", { p_refund_id: refundId });
      if (error) throw fromDb(error, "Nu am putut confirma restituirea.");
      return { id: refundId, confirmed: data === true };
    },
  }),
  defineTool({
    name: "get_card_payments_month",
    title: "Plățile cu cardul luna asta",
    description: "Suma încasată cu cardul luna aceasta, comisionul Stripe și suma netă, în bani.",
    input: z.object({}),
    kind: "read",
    roles: ["COACH", "CLUB"],
    run: async (_args, ctx) => {
      // A coach who owns a club picks the Stripe account, like the site's coach and club pages (00171).
      const { data, error } = ctx.ownedClubId
        ? await ctx.db.rpc("get_card_payments_month", { p_as: ctx.role === "CLUB" ? "club" : "coach" })
        : await ctx.db.rpc("get_card_payments_month");
      if (error) throw fromDb(error, "Nu am putut încărca plățile online.");
      const row = (data as Record<string, unknown>[] | null)?.[0];
      if (!row) throw new ToolError("Nu am putut încărca plățile online.", "EMPTY");
      return row;
    },
  }),
];

export const mediaTools = [
  defineTool({
    name: "set_offer_hero_photo",
    title: "Schimbă poza principală",
    description: "Înlocuiește poza principală a unui curs, unei activități sau taberei cu o imagine de la o adresă https.",
    input: z.object({
      kind: z.enum(["course", "activity", "camp"]),
      id: id("ofertei"),
      imageUrl: heroUrl,
    }),
    kind: "write",
    roles: ["COACH", "CLUB"],
    run: async ({ kind, id: offerId, imageUrl }, ctx) => {
      const table = ({ course: "courses", activity: "activities", camp: "camps" } as const)[kind];
      const { path, warning } = await setHeroFromUrl(ctx, table, offerId, imageUrl);
      return { id: offerId, heroPhotoStoragePath: path, ...(warning ? { warning } : {}) };
    },
  }),
];

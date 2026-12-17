import { z } from "npm:zod@4.3.6";
import { defineTool } from "../lib/define.ts";
import { fromDb, ToolError } from "../lib/errors.ts";
import { setHeroFromUrl } from "../lib/hero.ts";
import { heroUrl, id } from "./shared.ts";

export const paymentTools = [
  defineTool({
    name: "list_cash_payments",
    title: "Plățile cash",
    description: "Plățile cash ale părinților la ofertele tale: în așteptare (PENDING) sau confirmate (SUCCEEDED). Sumele sunt în subunități.",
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
    description: "Confirmă că ai primit banii cash. Ireversibil: înscrierea devine plătită și părintele e anunțat.",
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

import { z } from "npm:zod@4.3.6";
import { defineTool } from "../lib/define.ts";
import { fromDb, ToolError } from "../lib/errors.ts";
import { agePrice, overlappingAges, requirements } from "./camps.ts";
import { currency, id, requireClubIfClub } from "./shared.ts";

export const campTeamTools = [
  defineTool({
    name: "list_camp_templates",
    title: "Șabloanele de tabără",
    description: "Șabloanele tale de tabără (descriere, regulament, locație, prețuri pe vârstă), ca punct de plecare pentru save_camp.",
    input: z.object({}),
    kind: "read",
    roles: ["COACH", "CLUB"],
    run: async (_args, ctx) => {
      const clubId = requireClubIfClub(ctx);
      const query = ctx.db.from("camp_templates").select("*").order("name");
      const { data, error } = await (clubId ? query.eq("club_id", clubId) : query.eq("coach_id", ctx.userId));
      if (error) throw fromDb(error);
      return { templates: data ?? [] };
    },
  }),
  defineTool({
    name: "save_camp_template",
    title: "Salvează un șablon de tabără",
    description: "Salvează sau înlocuiește (după nume) un șablon de tabără.",
    input: z.object({
      name: z.string().trim().min(2).max(120),
      description: z.string().trim().max(10_000).nullable().optional(),
      rules: z.string().trim().max(20_000).nullable().optional(),
      locationId: id("locației").nullable().optional(),
      locationText: z.string().trim().max(300).nullable().optional(),
      capacity: z.number().int().min(1).max(10_000).nullable().optional(),
      allowCash: z.boolean().default(false),
      currency: currency.default("RON"),
      campRequirements: requirements.default([]),
      agePrices: z.array(agePrice).max(20).default([]),
    }),
    kind: "write",
    roles: ["COACH", "CLUB"],
    run: async (args, ctx) => {
      if (overlappingAges(args.agePrices)) throw new ToolError("Categoriile de vârstă se suprapun.", "INVALID");
      const clubId = requireClubIfClub(ctx);
      const { data, error } = await ctx.db.rpc("save_camp_template", {
        p_name: args.name,
        p_club_id: clubId,
        p_coach_id: clubId ? null : ctx.userId,
        p_description: args.description ?? null,
        p_rules: args.rules ?? null,
        p_location_id: args.locationId ?? null,
        p_location_text: args.locationText ?? null,
        p_capacity: args.capacity ?? null,
        p_allow_cash: args.allowCash,
        p_currency: args.currency,
        p_camp_requirements: args.campRequirements,
        p_age_prices: args.agePrices.map((p) => ({ age_from: p.ageFrom, age_to: p.ageTo, components: p.components })),
      });
      if (error) throw fromDb(error, "Nu am putut salva șablonul.");
      return { id: data };
    },
  }),
  defineTool({
    name: "delete_camp_template",
    title: "Șterge un șablon de tabără",
    description: "Șterge un șablon. Taberele create din el nu se schimbă.",
    input: z.object({ id: id("șablonului") }),
    kind: "destructive",
    roles: ["COACH", "CLUB"],
    run: async ({ id: templateId }, ctx) => {
      const { data, error } = await ctx.db.from("camp_templates").delete().eq("id", templateId).select("id").maybeSingle();
      if (error) throw fromDb(error);
      if (!data) throw new ToolError("Șablonul nu există sau nu ai acces la el.", "NOT_FOUND");
      return { id: templateId, deleted: true };
    },
  }),
  defineTool({
    name: "search_coaches",
    title: "Caută antrenori",
    description: "Caută antrenori după nume (minim 2 litere), ca să-i inviți la o tabără. Întoarce coachProfileId.",
    input: z.object({ text: z.string().trim().min(2).max(80) }),
    kind: "read",
    roles: ["COACH", "CLUB"],
    run: async ({ text }, ctx) => {
      const { data, error } = await ctx.db.from("coach_profiles")
        .select("id, profile:profiles!inner(name)")
        .ilike("profiles.name", `%${text.replace(/[%_,()]/g, " ")}%`)
        .limit(10);
      if (error) throw fromDb(error);
      return {
        coaches: ((data ?? []) as unknown as { id: string; profile: { name: string } | null }[])
          .map((r) => ({ coachProfileId: r.id, name: r.profile?.name ?? "Antrenor" })),
      };
    },
  }),
  defineTool({
    name: "invite_camp_coach",
    title: "Invită un antrenor la tabără",
    description: "Trimite o invitație; antrenorul o acceptă sau o refuză din contul lui.",
    input: z.object({ campId: id("taberei"), coachProfileId: id("profilului de antrenor (din search_coaches)") }),
    kind: "write",
    roles: ["COACH", "CLUB"],
    run: async ({ campId, coachProfileId }, ctx) => {
      const { error } = await ctx.db.from("camp_coaches").insert({ camp_id: campId, coach_profile_id: coachProfileId })
        .select("camp_id").single();
      if (error) throw fromDb(error, "Nu am putut trimite invitația.");
      return { campId, coachProfileId, status: "invited" };
    },
  }),
  defineTool({
    name: "remove_camp_coach",
    title: "Scoate un antrenor de la tabără",
    description: "Retrage invitația sau scoate antrenorul din echipa taberei.",
    input: z.object({ campId: id("taberei"), coachProfileId: id("profilului de antrenor") }),
    kind: "destructive",
    roles: ["COACH", "CLUB"],
    run: async ({ campId, coachProfileId }, ctx) => {
      const { error } = await ctx.db.from("camp_coaches").delete().eq("camp_id", campId)
        .eq("coach_profile_id", coachProfileId).select("camp_id").single();
      if (error) throw fromDb(error);
      return { campId, coachProfileId, removed: true };
    },
  }),
  defineTool({
    name: "respond_camp_invitation",
    title: "Răspunde la o invitație de tabără",
    description: "Acceptă sau refuză invitația ta la o tabără (vezi invitations în list_camps).",
    input: z.object({ campId: id("taberei"), accept: z.boolean() }),
    kind: "write",
    roles: ["COACH"],
    run: async ({ campId, accept }, ctx) => {
      const { error } = await ctx.db.rpc("raspunde_invitatie_tabara", { p_camp_id: campId, p_accept: accept });
      if (error) throw fromDb(error);
      return { campId, status: accept ? "accepted" : "declined" };
    },
  }),
];

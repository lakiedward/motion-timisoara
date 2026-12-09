import { z } from "npm:zod@4.3.6";
import type { ToolContext } from "../context.ts";
import { defineTool } from "../lib/define.ts";
import { fromDb, ToolError } from "../lib/errors.ts";
import { id, LOCATION_TYPES, requireClubIfClub } from "./shared.ts";

const LOCATION_IN_USE = "Locația este folosită de cursuri, activități sau tabere. O poți dezactiva.";

const fields = {
  name: z.string().trim().min(2).max(120).describe("Numele locației."),
  type: z.enum(LOCATION_TYPES).describe("Tipul locației (ex. POOL = bazin, GYM = sală de sport, OTHER = alt tip)."),
  address: z.string().trim().max(300).nullable().optional().describe("Strada și numărul."),
  city: z.string().trim().max(120).nullable().optional().describe("Orașul."),
  county: z.string().trim().max(120).nullable().optional().describe("Județul."),
  lat: z.number().min(-90).max(90).nullable().optional().describe("Latitudine, pentru hartă."),
  lng: z.number().min(-180).max(180).nullable().optional().describe("Longitudine, pentru hartă."),
  description: z.string().trim().max(2000).nullable().optional().describe("Detalii pentru părinți (acces, parcare)."),
};

const COLUMNS = "id, name, type, address, city, county, lat, lng, description, is_active, club_id, created_by_user_id";

function ownerFilter(ctx: ToolContext) {
  const clubId = requireClubIfClub(ctx);
  const query = ctx.db.from("locations").select(`${COLUMNS}, courses(count)`);
  return clubId ? query.eq("club_id", clubId) : query.eq("created_by_user_id", ctx.userId);
}

function pick(input: Record<string, unknown>) {
  const out: Record<string, unknown> = {};
  for (const key of Object.keys(fields)) if (key in input && input[key] !== undefined) out[key] = input[key];
  return out;
}

async function setActive(ctx: ToolContext, locationId: string, active: boolean) {
  const { data, error } = await ctx.db.from("locations").update({ is_active: active }).eq("id", locationId)
    .select("id, name, is_active").single();
  if (error) throw fromDb(error);
  return data;
}

export const locationTools = [
  defineTool({
    name: "list_locations",
    title: "Locațiile mele",
    description:
      "Locațiile tale (scope=mine) sau toate locațiile pe care le poți alege la un curs sau o activitate (scope=selectable).",
    input: z.object({
      scope: z.enum(["mine", "selectable"]).default("mine").describe("mine = ale tale; selectable = cele pe care le poți folosi."),
    }),
    kind: "read",
    roles: ["COACH", "CLUB"],
    run: async ({ scope }, ctx) => {
      if (scope === "selectable") {
        const clubId = requireClubIfClub(ctx);
        let query = ctx.db.from("locations").select("id, name, city, is_active").eq("is_active", true);
        if (clubId) query = query.or(`club_id.eq.${clubId},club_id.is.null`);
        const { data, error } = await query.order("name");
        if (error) throw fromDb(error);
        return { locations: data ?? [] };
      }
      const { data, error } = await ownerFilter(ctx).order("name");
      if (error) throw fromDb(error);
      return {
        locations: ((data ?? []) as Record<string, unknown>[]).map(({ courses, ...row }) => ({
          ...row,
          courseCount: (courses as { count: number }[] | undefined)?.[0]?.count ?? 0,
        })),
      };
    },
  }),
  defineTool({
    name: "create_location",
    title: "Adaugă o locație",
    description: "Creează o locație nouă (bazin, sală, teren), activă imediat.",
    input: z.object({ ...fields }),
    kind: "write",
    roles: ["COACH", "CLUB"],
    run: async (args, ctx) => {
      const clubId = requireClubIfClub(ctx);
      const { data, error } = await ctx.db.from("locations")
        .insert({ ...pick(args), club_id: clubId, created_by_user_id: ctx.userId, is_active: true })
        .select(COLUMNS).single();
      if (error) throw fromDb(error);
      return data;
    },
  }),
  defineTool({
    name: "update_location",
    title: "Modifică o locație",
    description: "Schimbă doar câmpurile date. O locație folosită și de alți organizatori nu poate fi mutată.",
    input: z.object(fields).partial().extend({ id: id("locației") }),
    kind: "write",
    roles: ["COACH", "CLUB"],
    run: async (args, ctx) => {
      const changes = pick(args as Record<string, unknown>);
      if (!Object.keys(changes).length) throw new ToolError("Nu ai dat niciun câmp de schimbat.", "INVALID");
      const { data, error } = await ctx.db.from("locations").update(changes).eq("id", args.id)
        .select(COLUMNS).single();
      if (error) throw fromDb(error);
      return data;
    },
  }),
  defineTool({
    name: "set_location_active",
    title: "Activează sau dezactivează o locație",
    description: "O locație dezactivată nu mai poate fi aleasă la oferte noi.",
    input: z.object({ id: id("locației"), active: z.boolean() }),
    kind: "destructive",
    roles: ["COACH", "CLUB"],
    run: ({ id: locationId, active }, ctx) => setActive(ctx, locationId, active),
  }),
  defineTool({
    name: "delete_location",
    title: "Șterge o locație",
    description:
      "Șterge definitiv o locație nefolosită. Dacă are cursuri, activități sau tabere legate, refuză; atunci dezactiveaz-o.",
    input: z.object({ id: id("locației") }),
    kind: "destructive",
    roles: ["COACH", "CLUB"],
    run: async ({ id: locationId }, ctx) => {
      const [camps, competitions] = await Promise.all(
        ["camps", "competitions"].map((table) =>
          ctx.db.from(table).select("id", { count: "exact", head: true }).eq("location_id", locationId)
        ),
      );
      if (camps.error) throw fromDb(camps.error);
      if (competitions.error) throw fromDb(competitions.error);
      if ((camps.count ?? 0) + (competitions.count ?? 0) > 0) {
        throw new ToolError(LOCATION_IN_USE, "HAS_HISTORY");
      }
      const { data, error } = await ctx.db.from("locations").delete().eq("id", locationId).select("id").maybeSingle();
      if (error?.code === "23503") {
        throw new ToolError(LOCATION_IN_USE, "HAS_HISTORY");
      }
      if (error) throw fromDb(error);
      if (!data) throw new ToolError("Locația nu mai există sau nu ai permisiunea să o ștergi.", "NOT_FOUND");
      return { id: locationId, deleted: true };
    },
  }),
];

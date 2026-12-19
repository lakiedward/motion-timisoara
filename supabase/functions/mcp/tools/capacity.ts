import { z } from "npm:zod@4.3.6";
import { defineTool } from "../lib/define.ts";
import { fromDb } from "../lib/errors.ts";
import { id } from "./shared.ts";

export const capacityTools = [
  defineTool({
    name: "set_offer_free_spots",
    title: "Setează locurile libere",
    description:
      "Pentru cereri de forma „mai lasă 5 locuri libere”. Serverul numără înscrișii, cu tot cu plățile în așteptare, și salvează totalul = înscriși + locuri libere. Nu calcula totalul singur. Pentru un total cerut direct folosește capacity la update_course, update_activity sau save_camp. Concursurile nu au limită de locuri.",
    input: z.object({
      kind: z.enum(["COURSE", "ACTIVITY", "CAMP"]),
      id: id("ofertei"),
      freeSpots: z.number().int().min(0).max(10_000).describe("Câte locuri rămân libere după salvare."),
    }),
    kind: "write",
    roles: ["COACH", "CLUB"],
    run: async ({ kind, id: offerId, freeSpots }, ctx) => {
      const { data, error } = await ctx.db.rpc("set_offer_free_spots", {
        p_kind: kind,
        p_offer_id: offerId,
        p_free_spots: freeSpots,
      });
      if (error) throw fromDb(error, "Nu am putut schimba locurile.");
      return { id: offerId, kind, ...data as { enrolled: number; freeSpots: number; capacity: number } };
    },
  }),
];

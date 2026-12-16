import { z } from "npm:zod@4.3.6";
import type { ToolContext } from "../context.ts";
import { CLUB_PENDING, defineTool } from "../lib/define.ts";
import { type DbError, fromDb, ToolError } from "../lib/errors.ts";
import { id, link, requireClubIfClub } from "./shared.ts";

const CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

export function randomClubCode(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(8));
  const chars = Array.from(bytes, (b) => CODE_ALPHABET[b % CODE_ALPHABET.length]);
  return `${chars.slice(0, 4).join("")}-${chars.slice(4).join("")}`;
}

const clubFields = {
  name: z.string().trim().min(2).max(150),
  description: z.string().trim().max(10_000).nullable(),
  website: z.string().trim().url().max(300).nullable(),
  email: z.string().trim().email().max(200).nullable(),
  phone: z.string().trim().max(40).nullable(),
  county: z.string().trim().max(120).nullable(),
  city: z.string().trim().max(120).nullable(),
  address: z.string().trim().max(300).nullable(),
  lat: z.number().min(-90).max(90).nullable(),
  lng: z.number().min(-180).max(180).nullable(),
  publicEmailConsent: z.boolean().describe("Emailul clubului apare public pe pagina clubului."),
};

const CLUB_COLUMN: Record<string, string> = {
  name: "name", description: "description", website: "website", email: "email", phone: "phone",
  county: "county", city: "city", address: "address", lat: "lat", lng: "lng",
  publicEmailConsent: "public_email_consent",
};

export const profileTools = [
  defineTool({
    name: "update_coach_profile",
    title: "Profilul meu de antrenor",
    description: "Schimbă numele, telefonul sau descrierea din profilul public de antrenor. Poza se schimbă cu set_profile_photo_from_url sau create_photo_upload_link.",
    input: z.object({
      name: z.string().trim().min(2).max(120).optional(),
      phone: z.string().trim().max(40).nullable().optional(),
      bio: z.string().trim().max(5000).nullable().optional(),
    }),
    kind: "write",
    roles: ["COACH"],
    run: async ({ name, phone, bio }, ctx) => {
      if (name === undefined && phone === undefined && bio === undefined) {
        throw new ToolError("Nu ai dat niciun câmp de schimbat.", "INVALID");
      }
      if (name !== undefined || phone !== undefined) {
        const changes: Record<string, unknown> = {};
        if (name !== undefined) changes.name = name;
        if (phone !== undefined) changes.phone = phone;
        const { error } = await ctx.db.from("profiles").update(changes).eq("id", ctx.userId).select("id").single();
        if (error) throw fromDb(error);
      }
      if (bio !== undefined) {
        const { data, error } = await ctx.db.from("coach_profiles").update({ bio }).eq("user_id", ctx.userId).select("id");
        if (error) throw fromDb(error);
        if (!data?.length) {
          const { error: insertError } = await ctx.db.from("coach_profiles").insert({ user_id: ctx.userId, bio });
          if (insertError) throw fromDb(insertError);
        }
      }
      return { updated: true, profileLink: link(ctx, "/coach/profile") };
    },
  }),
  defineTool({
    name: "update_club_profile",
    title: "Profilul clubului",
    description: "Schimbă datele publice ale clubului (doar câmpurile date). Sigla și poza clubului se schimbă cu set_club_image_from_url sau create_photo_upload_link.",
    input: z.object(clubFields).partial(),
    kind: "write",
    roles: ["CLUB"],
    run: async (args, ctx) => {
      const clubId = requireClubIfClub(ctx)!;
      const changes: Record<string, unknown> = {};
      for (const [key, column] of Object.entries(CLUB_COLUMN)) {
        const value = (args as Record<string, unknown>)[key];
        if (value !== undefined) changes[column] = value;
      }
      if (!Object.keys(changes).length) throw new ToolError("Nu ai dat niciun câmp de schimbat.", "INVALID");
      const { error } = await ctx.db.from("clubs").update(changes).eq("id", clubId).select("id").single();
      if (error) throw fromDb(error);
      return { id: clubId, updated: Object.keys(changes) };
    },
  }),
  defineTool({
    name: "resubmit_club",
    title: "Retrimite clubul la verificare",
    description:
      "Pentru un club respins sau cu aprobarea retrasă: după ce ai corectat profilul clubului, îl trimite din nou la verificarea unui administrator Motion, ca butonul „Retrimite la verificare” de pe site. Clubul trece din nou în așteptare.",
    input: z.object({}),
    kind: "write",
    roles: ["CLUB"],
    run: async (_args, ctx) => {
      const clubId = requireClubIfClub(ctx)!;
      const { error } = await ctx.db.rpc("resubmit_club", { p_club_id: clubId });
      if (error) throw resubmitError(error, ctx);
      return { id: clubId, resubmitted: true, message: CLUB_RESUBMITTED, approval: CLUB_PENDING };
    },
  }),
];

export const CLUB_RESUBMITTED = "Clubul a fost retrimis la verificare.";
export const RESUBMIT_ALREADY = "Clubul a fost deja retrimis la verificare.";
export const RESUBMIT_FAILED = "Nu am putut retrimite clubul. Încearcă din nou.";

export const RESUBMIT_APPROVED = "Clubul este aprobat, nu trebuie retrimis la verificare.";

export function resubmitError(error: DbError, ctx: Pick<ToolContext, "clubPending" | "clubRejection">): ToolError {
  switch (error.hint) {
    case "club_not_rejected":
      if (ctx.clubRejection) return new ToolError(RESUBMIT_ALREADY, "CLUB_NOT_REJECTED");
      return new ToolError(ctx.clubPending ? CLUB_PENDING : RESUBMIT_APPROVED, "CLUB_NOT_REJECTED");
    case "club_forbidden":
      return new ToolError("Doar proprietarul clubului poate cere o nouă verificare.", "CLUB_FORBIDDEN");
    case "club_not_found":
      return new ToolError("Clubul nu există.", "NOT_FOUND");
    default:
      return new ToolError(RESUBMIT_FAILED, "RESUBMIT_FAILED");
  }
}

export const clubTeamTools = [
  defineTool({
    name: "list_club_coaches",
    title: "Antrenorii clubului",
    description:
      "Antrenorii clubului: coachProfileId (pentru echipă), userId (pentru coachId la cursuri și activități), email și antrenorul principal.",
    input: z.object({}),
    kind: "read",
    roles: ["CLUB"],
    run: async (_args, ctx) => {
      const clubId = requireClubIfClub(ctx)!;
      const [contacts, roster] = await Promise.all([
        ctx.db.rpc("club_coach_contacts", { p_club_id: clubId }),
        ctx.db.from("club_coaches").select("coach_profile_id, is_head, coach_profile:coach_profiles(user_id)").eq("club_id", clubId),
      ]);
      if (contacts.error) throw fromDb(contacts.error);
      if (roster.error) throw fromDb(roster.error);
      type Roster = { coach_profile_id: string; is_head: boolean; coach_profile: { user_id: string } | null };
      const byProfile = new Map(((roster.data ?? []) as unknown as Roster[]).map((r) => [r.coach_profile_id, r]));
      return {
        coaches: ((contacts.data ?? []) as { coach_profile_id: string; name: string | null; email: string | null }[])
          .map((c) => ({
            coachProfileId: c.coach_profile_id,
            userId: byProfile.get(c.coach_profile_id)?.coach_profile?.user_id ?? null,
            name: c.name ?? "—",
            email: c.email ?? "",
            isHead: byProfile.get(c.coach_profile_id)?.is_head ?? false,
          })),
        addCoachLink: link(ctx, "/club/coaches"),
      };
    },
  }),
  defineTool({
    name: "remove_club_coach",
    title: "Scoate un antrenor din club",
    description: "Scoate antrenorul din echipa clubului. Contul lui rămâne.",
    input: z.object({ coachProfileId: id("profilului de antrenor") }),
    kind: "destructive",
    roles: ["CLUB"],
    run: async ({ coachProfileId }, ctx) => {
      const clubId = requireClubIfClub(ctx)!;
      const { error } = await ctx.db.from("club_coaches").delete().eq("club_id", clubId)
        .eq("coach_profile_id", coachProfileId).select("club_id").single();
      if (error) throw fromDb(error);
      return { coachProfileId, removed: true };
    },
  }),
  defineTool({
    name: "set_club_head_coach",
    title: "Antrenorul principal",
    description: "Alege antrenorul principal al clubului sau scoate-l (coachProfileId gol).",
    input: z.object({ coachProfileId: id("profilului de antrenor").nullable() }),
    kind: "write",
    roles: ["CLUB"],
    run: async ({ coachProfileId }, ctx) => {
      const clubId = requireClubIfClub(ctx)!;
      const { error } = await ctx.db.rpc("set_club_head_coach", { p_club_id: clubId, p_coach_profile_id: coachProfileId });
      if (error) throw fromDb(error);
      return { headCoachProfileId: coachProfileId };
    },
  }),
  defineTool({
    name: "list_club_invitation_codes",
    title: "Codurile de invitație ale clubului",
    description: "Codurile cu care antrenorii intră în club, cu utilizări și expirare.",
    input: z.object({}),
    kind: "read",
    roles: ["CLUB"],
    run: async (_args, ctx) => {
      const clubId = requireClubIfClub(ctx)!;
      const { data, error } = await ctx.db.from("club_invitation_codes")
        .select("id, code, max_uses, current_uses, expires_at, created_at").eq("club_id", clubId)
        .order("created_at", { ascending: false });
      if (error) throw fromDb(error);
      return { codes: data ?? [] };
    },
  }),
  defineTool({
    name: "create_club_invitation_code",
    title: "Cod nou de invitație",
    description: "Generează un cod pe care un antrenor îl folosește ca să intre în club.",
    input: z.object({
      maxUses: z.number().int().min(1).max(2_147_483_647).default(1),
      expiresAt: z.string().datetime({ offset: true }).nullable().optional().describe("Expirarea (ISO 8601); gol = fără."),
    }),
    kind: "write",
    roles: ["CLUB"],
    run: async ({ maxUses, expiresAt }, ctx) => {
      const clubId = requireClubIfClub(ctx)!;
      const code = randomClubCode();
      const { data, error } = await ctx.db.from("club_invitation_codes").insert({
        club_id: clubId,
        code,
        created_by_user_id: ctx.userId,
        max_uses: maxUses,
        current_uses: 0,
        expires_at: expiresAt ?? null,
      }).select("id, code, max_uses, expires_at").single();
      if (error) throw fromDb(error);
      return data;
    },
  }),
  defineTool({
    name: "delete_club_invitation_code",
    title: "Șterge un cod de invitație",
    description: "Codul nu mai poate fi folosit. Antrenorii care au intrat deja rămân.",
    input: z.object({ id: id("codului") }),
    kind: "destructive",
    roles: ["CLUB"],
    run: async ({ id: codeId }, ctx) => {
      const { error } = await ctx.db.from("club_invitation_codes").delete().eq("id", codeId).select("id").single();
      if (error) throw fromDb(error);
      return { id: codeId, deleted: true };
    },
  }),
];

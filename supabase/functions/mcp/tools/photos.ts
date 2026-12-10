import { z } from "npm:zod@4.3.6";
import type { ToolContext } from "../context.ts";
import { defineTool } from "../lib/define.ts";
import { fromDb, NOT_FOUND, ToolError } from "../lib/errors.ts";
import {
  BUCKETS,
  clearColumnImage,
  downloadImage,
  type ImageColumn,
  removeImage,
  setColumnImage,
  uploadImage,
} from "../lib/hero.ts";
import { id, link } from "./shared.ts";

export const GALLERY_MAX = 12;
export const CAPTION_MAX = 60;

export const GALLERY = {
  course: { table: "course_photos", parent: "course_id", offer: "courses", bucket: BUCKETS.courses },
  activity: { table: "activity_photos", parent: "activity_id", offer: "activities", bucket: BUCKETS.activities },
  camp: { table: "camp_photos", parent: "camp_id", offer: "camps", bucket: BUCKETS.camps },
} as const;

export type Offer = keyof typeof GALLERY;

export const PHOTO_PLACES = [
  "course_hero",
  "course_gallery",
  "activity_hero",
  "activity_gallery",
  "camp_hero",
  "camp_gallery",
  "club_logo",
  "club_hero",
  "profile_photo",
] as const;

export type PhotoPlace = (typeof PHOTO_PLACES)[number];

const offer = z.enum(["course", "activity", "camp"]).describe("Tipul ofertei: course (curs), activity (activitate) sau camp (tabără).");
const imageUrl = z.string().url().max(2000).describe("Adresa https publică a pozei (JPEG, PNG sau WebP, maxim 8 MB).");
const consent = z.literal(true).describe(
  "Trimite true doar după ce utilizatorul confirmă că părinții copiilor care apar în poză și-au dat acordul (aceeași bifă ca pe site).",
);
const clubImage = z.enum(["logo", "hero"]).describe("logo = sigla clubului; hero = poza mare din pagina clubului.");

type PhotoRow = { id: string; storage_path: string; display_order: number; caption: string | null };

const CLUB_COLUMN = { logo: "logo_storage_path", hero: "hero_photo_storage_path" } as const;
const CLUB_BUCKET = "club-assets";
const COACH_BUCKET = "coach-photos";

export function placeTarget(ctx: Pick<ToolContext, "role" | "clubId" | "userId">, place: PhotoPlace, givenId?: string): string {
  if (place === "club_logo" || place === "club_hero") {
    if (ctx.role !== "CLUB" || !ctx.clubId) throw new ToolError("Doar un cont de club își schimbă sigla și poza clubului.", "INVALID");
    return ctx.clubId;
  }
  if (place === "profile_photo") {
    if (ctx.role !== "COACH") {
      throw new ToolError("Poza de profil există doar la conturile de antrenor. La club folosește club_logo.", "INVALID");
    }
    return ctx.userId;
  }
  if (!givenId) throw new ToolError("Dă id-ul cursului, activității sau taberei.", "INVALID");
  return givenId;
}

export function reorder<T extends { id: string }>(rows: T[], photoId: string, position: number): T[] {
  const index = rows.findIndex((r) => r.id === photoId);
  if (index < 0) throw new ToolError(NOT_FOUND, "NOT_FOUND");
  const rest = rows.filter((r) => r.id !== photoId);
  const at = Math.min(Math.max(position, 1), rows.length) - 1;
  return [...rest.slice(0, at), rows[index], ...rest.slice(at)];
}

export function cleanCaption(caption: string): string | null {
  const trimmed = caption.trim();
  if (trimmed.length > CAPTION_MAX) {
    throw new ToolError(`Descrierea are cel mult ${CAPTION_MAX} de caractere.`, "INVALID");
  }
  return trimmed || null;
}

function publicUrl(ctx: ToolContext, bucket: string, path: string): string {
  return ctx.db.storage.from(bucket).getPublicUrl(path).data.publicUrl;
}

async function assertCanManage(ctx: ToolContext, place: PhotoPlace, targetId: string): Promise<void> {
  const { data, error } = await ctx.db.rpc("can_manage_photo_place", { p_place: place, p_target_id: targetId });
  if (error) throw fromDb(error);
  if (data !== true) throw new ToolError(NOT_FOUND, "NOT_FOUND");
}

async function readGallery(ctx: ToolContext, kind: Offer, offerId: string): Promise<PhotoRow[]> {
  const g = GALLERY[kind];
  const { data, error } = await ctx.db
    .from(g.table)
    .select("id, storage_path, display_order, caption")
    .eq(g.parent, offerId)
    .order("display_order")
    .order("id");
  if (error) throw fromDb(error);
  return (data ?? []) as PhotoRow[];
}

async function parentOf(ctx: ToolContext, kind: Offer, photoId: string): Promise<string> {
  const g = GALLERY[kind];
  const { data, error } = await ctx.db.from(g.table).select(g.parent).eq("id", photoId).maybeSingle();
  if (error) throw fromDb(error);
  const parent = (data as Record<string, string> | null)?.[g.parent];
  if (!parent) throw new ToolError(NOT_FOUND, "NOT_FOUND");
  await assertCanManage(ctx, `${kind}_gallery`, parent);
  return parent;
}

function galleryView(ctx: ToolContext, kind: Offer, rows: PhotoRow[]) {
  return rows.map((r, i) => ({
    id: r.id,
    position: i + 1,
    caption: r.caption,
    url: publicUrl(ctx, GALLERY[kind].bucket, r.storage_path),
  }));
}

function clubSlot(clubId: string, kind: "logo" | "hero"): ImageColumn {
  return { table: "clubs", column: CLUB_COLUMN[kind], id: clubId, bucket: CLUB_BUCKET, folder: `${clubId}/${kind}` };
}

async function coachPhotoPath(ctx: ToolContext): Promise<string | null> {
  const { data, error } = await ctx.db
    .from("coach_profiles")
    .select("photo_storage_path")
    .eq("user_id", ctx.userId)
    .maybeSingle();
  if (error) throw fromDb(error);
  return (data as { photo_storage_path: string | null } | null)?.photo_storage_path ?? null;
}

async function saveCoachPhotoPath(ctx: ToolContext, path: string | null): Promise<void> {
  const { data, error } = await ctx.db
    .from("coach_profiles")
    .update({ photo_storage_path: path })
    .eq("user_id", ctx.userId)
    .select("id");
  if (error) throw fromDb(error);
  if ((data ?? []).length) return;
  const { error: insertError } = await ctx.db
    .from("coach_profiles")
    .insert({ user_id: ctx.userId, photo_storage_path: path });
  if (insertError) throw fromDb(insertError);
}

export const photoTools = [
  defineTool({
    name: "list_photos",
    title: "Pozele unei oferte",
    description:
      "Poza principală și galeria unui curs, unei activități sau taberei, în ordinea de afișare, cu id-urile pozelor pentru ștergere, mutare și descriere.",
    input: z.object({ kind: offer, id: id("ofertei") }),
    kind: "read",
    roles: ["COACH", "CLUB"],
    run: async ({ kind, id: offerId }, ctx) => {
      await assertCanManage(ctx, `${kind}_gallery`, offerId);
      const g = GALLERY[kind];
      const { data, error } = await ctx.db.from(g.offer).select("hero_photo_storage_path").eq("id", offerId).single();
      if (error) throw fromDb(error);
      const hero = (data as { hero_photo_storage_path: string | null }).hero_photo_storage_path;
      const rows = await readGallery(ctx, kind, offerId);
      return {
        id: offerId,
        hero: hero ? publicUrl(ctx, g.bucket, hero) : null,
        gallery: galleryView(ctx, kind, rows),
        galleryMax: GALLERY_MAX,
      };
    },
  }),
  defineTool({
    name: "add_gallery_photo_from_url",
    title: "Adaugă o poză în galerie",
    description:
      "Adaugă la sfârșitul galeriei unui curs, unei activități sau taberei o poză de la o adresă https publică. Galeria ține cel mult 12 poze. Pentru o poză de pe telefonul utilizatorului folosește create_photo_upload_link.",
    input: z.object({
      kind: offer,
      id: id("ofertei"),
      imageUrl,
      caption: z.string().max(200).optional().describe(`Descriere scurtă, cel mult ${CAPTION_MAX} de caractere.`),
      consentConfirmed: consent,
    }),
    kind: "write",
    roles: ["COACH", "CLUB"],
    openWorld: true,
    run: async ({ kind, id: offerId, imageUrl: url, caption }, ctx) => {
      const text = caption === undefined ? null : cleanCaption(caption);
      await assertCanManage(ctx, `${kind}_gallery`, offerId);
      const rows = await readGallery(ctx, kind, offerId);
      if (rows.length >= GALLERY_MAX) {
        throw new ToolError("Galeria are deja 12 poze, cât e maximul. Șterge una ca să adaugi alta.", "GALLERY_FULL");
      }
      const image = await downloadImage(url);
      const g = GALLERY[kind];
      const path = await uploadImage(ctx, g.bucket, `${offerId}/gallery`, image);
      const row: Record<string, unknown> = {
        [g.parent]: offerId,
        storage_path: path,
        display_order: rows.reduce((max, r) => Math.max(max, r.display_order + 1), 0),
        caption: text,
        consent_confirmed_at: ctx.now().toISOString(),
      };
      if (kind === "course") row.content_type = image.type;
      const { data, error } = await ctx.db.from(g.table).insert(row).select("id").single();
      if (error) {
        await removeImage(ctx, g.bucket, path);
        throw fromDb(error, "Nu am putut adăuga poza în galerie.");
      }
      return {
        id: offerId,
        photoId: (data as { id: string }).id,
        position: rows.length + 1,
        url: publicUrl(ctx, g.bucket, path),
      };
    },
  }),
  defineTool({
    name: "delete_gallery_photo",
    title: "Șterge o poză din galerie",
    description: "Scoate o poză din galeria unui curs, unei activități sau taberei și șterge fișierul.",
    input: z.object({ kind: offer, photoId: id("pozei") }),
    kind: "destructive",
    roles: ["COACH", "CLUB"],
    run: async ({ kind, photoId }, ctx) => {
      const parent = await parentOf(ctx, kind, photoId);
      const g = GALLERY[kind];
      const { data, error } = await ctx.db.from(g.table).delete().eq("id", photoId).select("storage_path").maybeSingle();
      if (error) throw fromDb(error);
      if (!data) throw new ToolError(NOT_FOUND, "NOT_FOUND");
      await removeImage(ctx, g.bucket, (data as { storage_path: string }).storage_path);
      return { id: parent, photoId, deleted: true };
    },
  }),
  defineTool({
    name: "move_gallery_photo",
    title: "Mută o poză în galerie",
    description: "Mută o poză pe altă poziție în galerie (1 = prima). Celelalte poze se decalează.",
    input: z.object({
      kind: offer,
      photoId: id("pozei"),
      position: z.number().int().min(1).max(GALLERY_MAX).describe("Poziția nouă, de la 1."),
    }),
    kind: "write",
    roles: ["COACH", "CLUB"],
    run: async ({ kind, photoId, position }, ctx) => {
      const parent = await parentOf(ctx, kind, photoId);
      const rows = await readGallery(ctx, kind, parent);
      const ordered = reorder(rows, photoId, position);
      const g = GALLERY[kind];
      for (const [index, row] of ordered.entries()) {
        if (row.display_order === index) continue;
        const { error } = await ctx.db.from(g.table).update({ display_order: index }).eq("id", row.id).select("id").single();
        if (error) throw fromDb(error, "Nu am putut schimba ordinea pozelor.");
        row.display_order = index;
      }
      return { id: parent, gallery: galleryView(ctx, kind, ordered) };
    },
  }),
  defineTool({
    name: "set_gallery_photo_caption",
    title: "Descrierea unei poze din galerie",
    description: `Schimbă descrierea scurtă a unei poze din galerie (cel mult ${CAPTION_MAX} de caractere). Text gol = fără descriere.`,
    input: z.object({ kind: offer, photoId: id("pozei"), caption: z.string().max(200) }),
    kind: "write",
    roles: ["COACH", "CLUB"],
    run: async ({ kind, photoId, caption }, ctx) => {
      const text = cleanCaption(caption);
      const parent = await parentOf(ctx, kind, photoId);
      const { error } = await ctx.db.from(GALLERY[kind].table).update({ caption: text }).eq("id", photoId).select("id").single();
      if (error) throw fromDb(error);
      return { id: parent, photoId, caption: text };
    },
  }),
  defineTool({
    name: "set_club_image_from_url",
    title: "Schimbă sigla sau poza clubului",
    description:
      "Înlocuiește sigla clubului (logo) sau poza mare din pagina clubului (hero) cu o imagine de la o adresă https publică. Pentru o poză de pe telefon folosește create_photo_upload_link.",
    input: z.object({ kind: clubImage, imageUrl }),
    kind: "write",
    roles: ["CLUB"],
    openWorld: true,
    run: async ({ kind, imageUrl: url }, ctx) => {
      const clubId = placeTarget(ctx, kind === "logo" ? "club_logo" : "club_hero");
      const path = await setColumnImage(ctx, clubSlot(clubId, kind), url);
      return { id: clubId, kind, url: publicUrl(ctx, CLUB_BUCKET, path) };
    },
  }),
  defineTool({
    name: "clear_club_image",
    title: "Scoate sigla sau poza clubului",
    description: "Scoate sigla (logo) sau poza mare (hero) a clubului și șterge fișierul.",
    input: z.object({ kind: clubImage }),
    kind: "destructive",
    roles: ["CLUB"],
    run: async ({ kind }, ctx) => {
      const clubId = placeTarget(ctx, kind === "logo" ? "club_logo" : "club_hero");
      const removed = await clearColumnImage(ctx, clubSlot(clubId, kind));
      return { id: clubId, kind, removed: !!removed };
    },
  }),
  defineTool({
    name: "set_profile_photo_from_url",
    title: "Schimbă poza de profil",
    description:
      "Înlocuiește poza de profil a antrenorului cu o imagine de la o adresă https publică. Pentru o poză de pe telefon folosește create_photo_upload_link.",
    input: z.object({ imageUrl }),
    kind: "write",
    roles: ["COACH"],
    openWorld: true,
    run: async ({ imageUrl: url }, ctx) => {
      const image = await downloadImage(url);
      const before = await coachPhotoPath(ctx);
      const path = await uploadImage(ctx, COACH_BUCKET, ctx.userId, image);
      try {
        await saveCoachPhotoPath(ctx, path);
      } catch (error) {
        await removeImage(ctx, COACH_BUCKET, path);
        throw error;
      }
      if (before !== path) await removeImage(ctx, COACH_BUCKET, before);
      return { id: ctx.userId, url: publicUrl(ctx, COACH_BUCKET, path) };
    },
  }),
  defineTool({
    name: "clear_profile_photo",
    title: "Scoate poza de profil",
    description: "Scoate poza de profil a antrenorului și șterge fișierul.",
    input: z.object({}),
    kind: "destructive",
    roles: ["COACH"],
    run: async (_args, ctx) => {
      const before = await coachPhotoPath(ctx);
      if (!before) return { id: ctx.userId, removed: false };
      await saveCoachPhotoPath(ctx, null);
      await removeImage(ctx, COACH_BUCKET, before);
      return { id: ctx.userId, removed: true };
    },
  }),
  defineTool({
    name: "create_photo_upload_link",
    title: "Link pentru încărcat poze de pe telefon",
    description:
      "Creează un link Motion pentru un singur loc de poze (de exemplu galeria unei tabere). Dă-i utilizatorului linkul: îl deschide pe telefon, conectat cu același cont Motion, și alege pozele. Linkul e valabil 30 de minute și se folosește o dată. Apoi verifică rezultatul cu list_photos. Locuri: course_hero, course_gallery, activity_hero, activity_gallery, camp_hero, camp_gallery (cu id-ul ofertei), club_logo, club_hero (cont de club), profile_photo (cont de antrenor).",
    input: z.object({
      place: z.enum(PHOTO_PLACES),
      id: id("cursului, activității sau taberei").optional().describe("Obligatoriu pentru course_*, activity_* și camp_*."),
    }),
    kind: "write",
    roles: ["COACH", "CLUB"],
    run: async ({ place, id: givenId }, ctx) => {
      const targetId = placeTarget(ctx, place, givenId);
      await ctx.db.from("photo_upload_links").delete().lt("expires_at", ctx.now().toISOString());
      const { data, error } = await ctx.db
        .from("photo_upload_links")
        .insert({ place, target_id: targetId, client_id: ctx.clientId.slice(0, 200) })
        .select("id, expires_at")
        .single();
      if (error?.code === "42501") throw new ToolError(NOT_FOUND, "NOT_FOUND");
      if (error) throw fromDb(error, "Nu am putut crea linkul de încărcare.");
      const row = data as { id: string; expires_at: string };
      return { id: targetId, place, linkId: row.id, url: link(ctx, `/incarca-poze/${row.id}`), expiresAt: row.expires_at };
    },
  }),
];

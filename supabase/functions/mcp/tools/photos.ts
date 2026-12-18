import { z } from "npm:zod@4.3.6";
import type { ToolContext } from "../context.ts";
import { AS_CLUB_ONLY, defineTool } from "../lib/define.ts";
import { fromDb, NOT_FOUND, ToolError } from "../lib/errors.ts";
import {
  BUCKETS,
  clearColumnImage,
  downloadImage,
  dropIfUnused,
  FILE_LEFT,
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

export function placeTarget(
  ctx: Pick<ToolContext, "role" | "clubId" | "userId" | "ownedClubId">,
  place: PhotoPlace,
  givenId?: string,
): string {
  if (place === "club_logo" || place === "club_hero") {
    if (ctx.role === "COACH" && ctx.ownedClubId) throw new ToolError(AS_CLUB_ONLY, "INVALID");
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

const CHANGED = "Poza a fost schimbată între timp din altă parte. Încearcă din nou.";

/** Writes the coach photo only if it is still `before` (no lost parallel change). */
async function saveCoachPhotoPath(ctx: ToolContext, before: string | null, path: string | null): Promise<void> {
  const query = ctx.db.from("coach_profiles").update({ photo_storage_path: path }).eq("user_id", ctx.userId);
  const { data, error } = await (before === null ? query.is("photo_storage_path", null) : query.eq("photo_storage_path", before))
    .select("id");
  if (error) throw fromDb(error);
  if ((data ?? []).length) return;
  const { count, error: countError } = await ctx.db
    .from("coach_profiles")
    .select("id", { count: "exact", head: true })
    .eq("user_id", ctx.userId);
  if (countError) throw fromDb(countError);
  if (count) throw new ToolError(CHANGED, "CONFLICT");
  const { error: insertError } = await ctx.db
    .from("coach_profiles")
    .insert({ user_id: ctx.userId, photo_storage_path: path });
  if (insertError) throw fromDb(insertError);
}

/** True when the file is no longer in Storage (removed now or already missing). */
async function fileGone(ctx: ToolContext, bucket: string, path: string): Promise<boolean> {
  if (await removeImage(ctx, bucket, path)) return true;
  const cut = path.lastIndexOf("/");
  const { data, error } = await ctx.db.storage
    .from(bucket)
    .list(path.slice(0, cut), { search: path.slice(cut + 1), limit: 1 });
  return !error && !(data ?? []).some((f: { name: string }) => f.name === path.slice(cut + 1));
}

export const photoTools = [
  defineTool({
    name: "list_photos",
    title: "Pozele unei oferte",
    description:
      "Poza principală și galeria unui curs, unei activități sau taberei, în ordinea de afișare, cu id-urile pozelor pentru ștergere, mutare și descriere. Nu arată sigla sau poza clubului și nici poza de profil a antrenorului.",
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
      const image = ctx.selectedImage ? ctx.selectedImage(url) : await downloadImage(url);
      const g = GALLERY[kind];
      const path = await uploadImage(ctx, g.bucket, `${offerId}/gallery`, image);
      // Position, consent stamp and the 12-photo cap are decided in the
      // database after a lock on the gallery, so parallel adds never share
      // a position.
      const { data, error } = await ctx.db.rpc("add_gallery_photo", {
        p_kind: kind,
        p_offer_id: offerId,
        p_storage_path: path,
        p_caption: text,
        p_consent: true,
      });
      if (error) {
        await dropIfUnused(ctx, g.bucket, path, async () => {
          const { count, error: e } = await ctx.db.from(g.table).select("id", { count: "exact", head: true })
            .eq("storage_path", path);
          if (e) throw e;
          return !!count;
        });
        throw fromDb(error, "Nu am putut adăuga poza în galerie.");
      }
      const added = data as { photoId: string; position: number };
      return {
        id: offerId,
        photoId: added.photoId,
        position: added.position,
        url: publicUrl(ctx, g.bucket, path),
      };
    },
  }),
  defineTool({
    name: "delete_gallery_photo",
    title: "Șterge o poză din galerie",
    description:
      "Scoate o poză din galeria unui curs, unei activități sau taberei și șterge fișierul. Întâi se șterge fișierul: dacă stocarea nu confirmă, poza rămâne neschimbată și se poate încerca din nou.",
    input: z.object({ kind: offer, photoId: id("pozei") }),
    kind: "destructive",
    roles: ["COACH", "CLUB"],
    run: async ({ kind, photoId }, ctx) => {
      const parent = await parentOf(ctx, kind, photoId);
      const g = GALLERY[kind];
      const { data: row, error: readError } = await ctx.db.from(g.table).select("storage_path").eq("id", photoId)
        .maybeSingle();
      if (readError) throw fromDb(readError);
      if (!row) throw new ToolError(NOT_FOUND, "NOT_FOUND");
      // File first: a photo whose consent is withdrawn must not stay public
      // after the gallery row is gone. If Storage does not confirm, nothing
      // changed and the call can be repeated; if the row delete then fails,
      // repeating it finds the file already gone and finishes the job.
      if (!(await fileGone(ctx, g.bucket, (row as { storage_path: string }).storage_path))) {
        throw new ToolError("Nu am putut șterge fișierul pozei din stocare. Poza a rămas în galerie; încearcă din nou.", "STORAGE");
      }
      const { data, error } = await ctx.db.from(g.table).delete().eq("id", photoId).select("id");
      if (error || !(data ?? []).length) {
        throw new ToolError(
          "Fișierul pozei a fost șters, dar rândul din galerie nu. Repetă ștergerea ca să termini.",
          "STORAGE",
        );
      }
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
      const { data, error } = await ctx.db.rpc("move_gallery_photo", {
        p_kind: kind,
        p_photo_id: photoId,
        p_position: position,
      });
      if (error) throw fromDb(error, "Nu am putut schimba ordinea pozelor.");
      const parent = data as string;
      return { id: parent, gallery: galleryView(ctx, kind, await readGallery(ctx, kind, parent)) };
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
      const { path, oldFileRemoved } = await setColumnImage(ctx, clubSlot(clubId, kind), url);
      return { id: clubId, kind, url: publicUrl(ctx, CLUB_BUCKET, path), ...(oldFileRemoved ? {} : { warning: FILE_LEFT }) };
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
      const { removed, fileRemoved } = await clearColumnImage(ctx, clubSlot(clubId, kind));
      return { id: clubId, kind, removed: !!removed, ...(fileRemoved ? {} : { warning: FILE_LEFT }) };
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
        await saveCoachPhotoPath(ctx, before, path);
      } catch (error) {
        await dropIfUnused(ctx, COACH_BUCKET, path, async () => (await coachPhotoPath(ctx)) === path);
        throw error;
      }
      const oldFileRemoved = await removeImage(ctx, COACH_BUCKET, before);
      return { id: ctx.userId, url: publicUrl(ctx, COACH_BUCKET, path), ...(oldFileRemoved ? {} : { warning: FILE_LEFT }) };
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
      await saveCoachPhotoPath(ctx, before, null);
      const fileRemoved = await removeImage(ctx, COACH_BUCKET, before);
      return { id: ctx.userId, removed: true, ...(fileRemoved ? {} : { warning: FILE_LEFT }) };
    },
  }),
  defineTool({
    name: "create_photo_upload_link",
    title: "Link pentru încărcat poze de pe telefon",
    description:
      "Creează un link Motion pentru un singur loc de poze (de exemplu galeria unei tabere). Dă-i utilizatorului linkul: îl deschide pe telefon, conectat cu același cont Motion, și alege pozele. Linkul e valabil 30 de minute și se folosește o dată. Pentru course_*, activity_* și camp_* poți verifica apoi rezultatul cu list_photos; pentru club_logo, club_hero și profile_photo nu există o unealtă de verificare, deci întreabă utilizatorul dacă pagina i-a arătat „Gata”. Locuri: course_hero, course_gallery, activity_hero, activity_gallery, camp_hero, camp_gallery (cu id-ul ofertei), club_logo, club_hero (cont de club), profile_photo (cont de antrenor).",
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
        .insert({ place, target_id: targetId })
        .select("id, expires_at")
        .single();
      if (error?.code === "42501") throw new ToolError(NOT_FOUND, "NOT_FOUND");
      if (error) throw fromDb(error, "Nu am putut crea linkul de încărcare.");
      const row = data as { id: string; expires_at: string };
      return { id: targetId, place, linkId: row.id, url: link(ctx, `/incarca-poze/${row.id}`), expiresAt: row.expires_at };
    },
  }),
];

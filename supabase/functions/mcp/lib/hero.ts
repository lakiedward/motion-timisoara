import type { ToolContext } from "../context.ts";
import { fromDb, ToolError } from "./errors.ts";

export const HERO_MAX_BYTES = 8 * 1024 * 1024;
const FETCH_TIMEOUT_MS = 10_000;
const MAX_REDIRECTS = 3;
const REDIRECT_STATUSES = new Set([301, 302, 303, 307, 308]);

export type HeroTarget = "courses" | "activities" | "camps";

const BUCKETS: Record<HeroTarget, string> = {
  courses: "course-photos",
  activities: "activity-photos",
  camps: "camp-photos",
};

export function sniffImage(bytes: Uint8Array): { ext: string; type: string } | null {
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return { ext: "jpg", type: "image/jpeg" };
  }
  if (
    bytes.length >= 8 && bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e &&
    bytes[3] === 0x47 && bytes[4] === 0x0d && bytes[5] === 0x0a && bytes[6] === 0x1a && bytes[7] === 0x0a
  ) {
    return { ext: "png", type: "image/png" };
  }
  const ascii = (from: number, to: number) => String.fromCharCode(...bytes.slice(from, to));
  if (bytes.length >= 12 && ascii(0, 4) === "RIFF" && ascii(8, 12) === "WEBP") {
    return { ext: "webp", type: "image/webp" };
  }
  return null;
}

export function checkImageUrl(raw: string): URL {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new ToolError("Adresa pozei nu este un URL valid.", "INVALID_URL");
  }
  const host = url.hostname.toLowerCase();
  const ipLiteral = /^\d{1,3}(\.\d{1,3}){3}$/.test(host) || host.startsWith("[") || host.includes(":");
  if (
    url.protocol !== "https:" || ipLiteral || host === "localhost" || host.endsWith(".localhost") ||
    host.endsWith(".local") || host.endsWith(".internal") || !host.includes(".") || url.username || url.password
  ) {
    throw new ToolError("Poza trebuie să fie la o adresă publică https://, fără IP sau date de logare.", "INVALID_URL");
  }
  return url;
}

export async function downloadImage(
  raw: string,
  fetcher: typeof fetch = fetch,
): Promise<{ bytes: Uint8Array; ext: string; type: string }> {
  let url = checkImageUrl(raw);
  const signal = AbortSignal.timeout(FETCH_TIMEOUT_MS);
  let response: Response | null = null;
  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    try {
      response = await fetcher(url, {
        redirect: "manual",
        credentials: "omit",
        signal,
        headers: { Accept: "image/jpeg,image/png,image/webp" },
      });
    } catch {
      throw new ToolError("Nu am putut descărca poza de la adresa dată.", "DOWNLOAD");
    }
    const location = REDIRECT_STATUSES.has(response.status) ? response.headers.get("location") : null;
    if (!location) break;
    await response.body?.cancel();
    if (hop === MAX_REDIRECTS) {
      throw new ToolError("Adresa pozei redirecționează de prea multe ori.", "DOWNLOAD");
    }
    url = checkImageUrl(URL.canParse(location, url) ? new URL(location, url).href : location);
  }
  if (!response) throw new ToolError("Nu am putut descărca poza de la adresa dată.", "DOWNLOAD");
  if (!response.ok || !response.body) {
    throw new ToolError(`Adresa pozei a răspuns cu eroarea ${response.status}.`, "DOWNLOAD");
  }
  const declared = Number(response.headers.get("content-length") ?? "0");
  if (declared > HERO_MAX_BYTES) throw new ToolError("Poza are peste 8 MB.", "TOO_LARGE");
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.length;
    if (size > HERO_MAX_BYTES) {
      await reader.cancel();
      throw new ToolError("Poza are peste 8 MB.", "TOO_LARGE");
    }
    chunks.push(value);
  }
  const bytes = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.length;
  }
  const kind = sniffImage(bytes);
  if (!kind) throw new ToolError("Poza trebuie să fie JPEG, PNG sau WebP.", "NOT_IMAGE");
  return { bytes, ...kind };
}

export async function setHeroFromUrl(
  ctx: ToolContext,
  table: HeroTarget,
  id: string,
  imageUrl: string,
  fetcher: typeof fetch = fetch,
): Promise<string> {
  const image = await downloadImage(imageUrl, fetcher);
  const { data: before, error: readError } = await ctx.db
    .from(table)
    .select("hero_photo_storage_path")
    .eq("id", id)
    .single();
  if (readError) throw fromDb(readError);
  const bucket = BUCKETS[table];
  const path = `${id}/hero/${crypto.randomUUID()}.${image.ext}`;
  const { error: uploadError } = await ctx.db.storage
    .from(bucket)
    .upload(path, image.bytes, { contentType: image.type, upsert: false });
  if (uploadError) throw new ToolError("Nu am putut încărca poza.", "UPLOAD");
  const { error } = await ctx.db
    .from(table)
    .update({ hero_photo_storage_path: path })
    .eq("id", id)
    .select("id")
    .single();
  if (error) {
    await ctx.db.storage.from(bucket).remove([path]);
    throw fromDb(error);
  }
  const old = (before as { hero_photo_storage_path: string | null } | null)?.hero_photo_storage_path;
  if (old && old !== path) await ctx.db.storage.from(bucket).remove([old]);
  return path;
}

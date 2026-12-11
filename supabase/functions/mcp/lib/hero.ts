import type { ToolContext } from "../context.ts";
import { fromDb, ToolError } from "./errors.ts";

export const HERO_MAX_BYTES = 8 * 1024 * 1024;
const FETCH_TIMEOUT_MS = 10_000;
const MAX_REDIRECTS = 3;
const REDIRECT_STATUSES = new Set([301, 302, 303, 307, 308]);

export type HeroTarget = "courses" | "activities" | "camps";

export const BUCKETS: Record<HeroTarget, string> = {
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

const PUBLIC_ONLY = "Poza trebuie să fie la o adresă publică https://, fără IP sau date de logare.";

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
    throw new ToolError(PUBLIC_ONLY, "INVALID_URL");
  }
  return url;
}

function ipv4Private(ip: string): boolean {
  const p = ip.split(".").map(Number);
  if (p.length !== 4 || p.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) return true;
  const [a, b, c] = p;
  return a === 0 || a === 10 || a === 127 || a >= 224 ||
    (a === 100 && b >= 64 && b <= 127) ||
    (a === 169 && b === 254) ||
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 168) ||
    (a === 192 && b === 0 && (c === 0 || c === 2)) ||
    (a === 198 && (b === 18 || b === 19)) ||
    (a === 198 && b === 51 && c === 100) ||
    (a === 203 && b === 0 && c === 113);
}

function ipv6Groups(ip: string): number[] | null {
  let text = ip.toLowerCase().replace(/^\[|\]$/g, "").split("%")[0];
  const v4 = text.match(/(\d{1,3}(?:\.\d{1,3}){3})$/);
  if (v4) {
    const p = v4[1].split(".").map(Number);
    text = text.slice(0, -v4[1].length) + `${((p[0] << 8) | p[1]).toString(16)}:${((p[2] << 8) | p[3]).toString(16)}`;
  }
  const halves = text.split("::");
  if (halves.length > 2) return null;
  const head = halves[0] ? halves[0].split(":") : [];
  const tail = halves.length === 2 && halves[1] ? halves[1].split(":") : [];
  const fill = halves.length === 2 ? 8 - head.length - tail.length : 0;
  const all = [...head, ...Array(Math.max(fill, 0)).fill("0"), ...tail];
  if (all.length !== 8 || all.some((g) => !/^[0-9a-f]{1,4}$/.test(g))) return null;
  return all.map((g) => parseInt(g, 16));
}

/** True for any address that is not a public unicast one (private, loopback, link-local, metadata, ...). */
export function isPrivateAddress(ip: string): boolean {
  if (!ip.includes(":")) return ipv4Private(ip);
  const g = ipv6Groups(ip);
  if (!g) return true;
  const embedded = (hi: number, lo: number) => `${hi >> 8}.${hi & 255}.${lo >> 8}.${lo & 255}`;
  if (g.slice(0, 5).every((x) => x === 0) && (g[5] === 0xffff || g[5] === 0)) {
    return g[5] === 0 && g[6] === 0 && g[7] <= 1 ? true : ipv4Private(embedded(g[6], g[7]));
  }
  if (g[0] === 0x64 && g[1] === 0xff9b) return ipv4Private(embedded(g[6], g[7]));
  return (g[0] & 0xfe00) === 0xfc00 || (g[0] & 0xffc0) === 0xfe80 || (g[0] & 0xff00) === 0xff00 ||
    (g[0] === 0x2001 && g[1] === 0x0db8) || (g[0] === 0x0100 && g[1] === 0 && g[2] === 0 && g[3] === 0) ||
    (g[0] === 0x2002 && ipv4Private(embedded(g[1], g[2])));
}

export type Resolver = (host: string) => Promise<string[]>;

export const resolveHost: Resolver = async (host) => {
  const found = await Promise.allSettled([
    Deno.resolveDns(host, "A"),
    Deno.resolveDns(host, "AAAA"),
  ]);
  return found.flatMap((r) => (r.status === "fulfilled" ? r.value : []));
};

/** Resolves the host and refuses it when any of its addresses is not public. */
export async function checkResolvedHost(url: URL, resolve: Resolver): Promise<void> {
  let addresses: string[];
  try {
    addresses = await resolve(url.hostname);
  } catch {
    addresses = [];
  }
  if (!addresses.length) throw new ToolError("Nu am găsit serverul de la adresa pozei.", "DOWNLOAD");
  if (addresses.some(isPrivateAddress)) throw new ToolError(PUBLIC_ONLY, "INVALID_URL");
}

const DRIVE_HOSTS = new Set(["drive.google.com", "docs.google.com"]);
const DRIVE_ID = /^[A-Za-z0-9_-]{10,}$/;

/**
 * Public Google Drive links: /file/d/ID/view, /open?id=ID and /uc?id=ID all go
 * to the same direct download address, so every form behaves the same.
 */
export function directDriveUrl(url: URL): URL {
  if (!DRIVE_HOSTS.has(url.hostname.toLowerCase())) return url;
  const fromPath = url.pathname.match(/^\/file\/d\/([^/]+)/)?.[1];
  const fromQuery = /^\/(open|uc)\/?$/.test(url.pathname) ? url.searchParams.get("id") : null;
  const id = fromPath ?? fromQuery;
  if (!id || !DRIVE_ID.test(id)) {
    throw new ToolError(
      "Din Google Drive merge doar linkul unui singur fișier (Distribuie → Copiază linkul), nu al unui dosar.",
      "INVALID_URL",
    );
  }
  return new URL(`https://drive.usercontent.google.com/download?id=${id}&export=download`);
}

function isGoogle(url: URL): boolean {
  const host = url.hostname.toLowerCase();
  return DRIVE_HOSTS.has(host) || host === "drive.usercontent.google.com";
}

export async function downloadImage(
  raw: string,
  fetcher: typeof fetch = fetch,
  resolve: Resolver = resolveHost,
): Promise<DownloadedImage> {
  let url = directDriveUrl(checkImageUrl(raw));
  const fromDrive = isGoogle(url);
  const signal = AbortSignal.timeout(FETCH_TIMEOUT_MS);
  let response: Response | null = null;
  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    await checkResolvedHost(url, resolve);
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
    await response.body?.cancel().catch(() => undefined);
    if (hop === MAX_REDIRECTS) {
      throw new ToolError("Adresa pozei redirecționează de prea multe ori.", "DOWNLOAD");
    }
    url = checkImageUrl(URL.canParse(location, url) ? new URL(location, url).href : location);
  }
  if (!response) throw new ToolError("Nu am putut descărca poza de la adresa dată.", "DOWNLOAD");
  if (!response.ok || !response.body) {
    await response.body?.cancel().catch(() => undefined);
    if (fromDrive && (response.status === 401 || response.status === 403 || response.status === 404)) {
      throw new ToolError(DRIVE_NOT_PUBLIC, "DOWNLOAD");
    }
    throw new ToolError(`Adresa pozei a răspuns cu eroarea ${response.status}.`, "DOWNLOAD");
  }
  const declared = Number(response.headers.get("content-length") ?? "0");
  if (declared > HERO_MAX_BYTES) {
    await response.body.cancel().catch(() => undefined);
    throw new ToolError("Poza are peste 8 MB.", "TOO_LARGE");
  }
  const bytes = await readCapped(response.body);
  const kind = sniffImage(bytes);
  if (!kind) {
    if (fromDrive) throw new ToolError(DRIVE_NOT_PUBLIC, "NOT_IMAGE");
    const html = (response.headers.get("content-type") ?? "").includes("text/html");
    throw new ToolError(
      html
        ? "Adresa duce la o pagină web, nu la poză. Dă adresa directă a imaginii (clic dreapta pe poză → Copiază adresa imaginii)."
        : "Poza trebuie să fie JPEG, PNG sau WebP.",
      "NOT_IMAGE",
    );
  }
  return { bytes, ...kind };
}

const DRIVE_NOT_PUBLIC =
  "Fișierul din Google Drive nu se poate descărca direct: trebuie partajat cu „Oricine are linkul” și să fie o poză JPEG, PNG sau WebP de cel mult 8 MB.";

async function readCapped(body: ReadableStream<Uint8Array>): Promise<Uint8Array> {
  const reader = body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.length;
      if (size > HERO_MAX_BYTES) throw new ToolError("Poza are peste 8 MB.", "TOO_LARGE");
      chunks.push(value);
    }
  } catch (error) {
    await reader.cancel().catch(() => undefined);
    if (error instanceof ToolError) throw error;
    throw new ToolError("Descărcarea pozei s-a întrerupt. Încearcă din nou.", "DOWNLOAD");
  } finally {
    reader.releaseLock();
  }
  const bytes = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.length;
  }
  return bytes;
}

export type DownloadedImage = { bytes: Uint8Array; ext: string; type: string };

export type ImageColumn = { table: string; column: string; id: string; bucket: string; folder: string };

export async function uploadImage(
  ctx: ToolContext,
  bucket: string,
  folder: string,
  image: DownloadedImage,
): Promise<string> {
  const path = `${folder}/${crypto.randomUUID()}.${image.ext}`;
  const { error } = await ctx.db.storage
    .from(bucket)
    .upload(path, image.bytes, { contentType: image.type, upsert: false });
  if (error) throw new ToolError("Nu am putut încărca poza.", "UPLOAD");
  return path;
}

/**
 * Removes a stored file and says whether Storage confirmed it, retrying once.
 * Callers report a false result instead of hiding it: the file would stay
 * public with nothing pointing to it.
 */
export async function removeImage(ctx: ToolContext, bucket: string, path: string | null | undefined): Promise<boolean> {
  if (!path) return true;
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const { data, error } = await ctx.db.storage.from(bucket).remove([path]);
      if (!error && (data ?? []).length > 0) return true;
    } catch {
      // retried once below
    }
  }
  return false;
}

export const FILE_LEFT =
  "Schimbarea e salvată, dar fișierul vechi nu s-a putut șterge din stocare și a rămas accesibil la adresa lui. Spune-i utilizatorului; se poate încerca din nou mai târziu.";

export async function readImagePath(ctx: ToolContext, slot: ImageColumn): Promise<string | null> {
  const { data, error } = await ctx.db.from(slot.table).select(slot.column).eq("id", slot.id).single();
  if (error) throw fromDb(error);
  return (data as unknown as Record<string, string | null> | null)?.[slot.column] ?? null;
}

/**
 * After a failed write the new file is removed only when the row surely does
 * not point to it: a write that committed but lost its answer must not end up
 * referencing a deleted file.
 */
export async function dropIfUnused(
  ctx: ToolContext,
  bucket: string,
  path: string,
  stillUsed: () => Promise<boolean>,
): Promise<void> {
  let used: boolean;
  try {
    used = await stillUsed();
  } catch {
    return;
  }
  if (!used) await removeImage(ctx, bucket, path);
}

export type ImageChange = { path: string; oldFileRemoved: boolean };

export async function writeColumnImage(
  ctx: ToolContext,
  slot: ImageColumn,
  image: DownloadedImage,
): Promise<ImageChange> {
  const before = await readImagePath(ctx, slot);
  const path = await uploadImage(ctx, slot.bucket, slot.folder, image);
  const query = ctx.db.from(slot.table).update({ [slot.column]: path }).eq("id", slot.id);
  const { data, error } = await (before === null ? query.is(slot.column, null) : query.eq(slot.column, before))
    .select("id");
  if (error) {
    await dropIfUnused(ctx, slot.bucket, path, async () => (await readImagePath(ctx, slot)) === path);
    throw fromDb(error);
  }
  if (!(data ?? []).length) {
    await removeImage(ctx, slot.bucket, path);
    throw new ToolError("Poza a fost schimbată între timp din altă parte. Încearcă din nou.", "CONFLICT");
  }
  return { path, oldFileRemoved: await removeImage(ctx, slot.bucket, before) };
}

export async function setColumnImage(
  ctx: ToolContext,
  slot: ImageColumn,
  imageUrl: string,
  fetcher: typeof fetch = fetch,
): Promise<ImageChange> {
  return writeColumnImage(ctx, slot, await downloadImage(imageUrl, fetcher));
}

export async function clearColumnImage(
  ctx: ToolContext,
  slot: ImageColumn,
): Promise<{ removed: string | null; fileRemoved: boolean }> {
  const before = await readImagePath(ctx, slot);
  if (before === null) return { removed: null, fileRemoved: true };
  const { data, error } = await ctx.db
    .from(slot.table)
    .update({ [slot.column]: null })
    .eq("id", slot.id)
    .eq(slot.column, before)
    .select("id");
  if (error) throw fromDb(error);
  if (!(data ?? []).length) {
    throw new ToolError("Poza a fost schimbată între timp din altă parte. Încearcă din nou.", "CONFLICT");
  }
  return { removed: before, fileRemoved: await removeImage(ctx, slot.bucket, before) };
}

export function heroSlot(table: HeroTarget, id: string): ImageColumn {
  return { table, column: "hero_photo_storage_path", id, bucket: BUCKETS[table], folder: `${id}/hero` };
}

export async function setHeroFromUrl(
  ctx: ToolContext,
  table: HeroTarget,
  id: string,
  imageUrl: string,
  fetcher: typeof fetch = fetch,
): Promise<string> {
  return (await setColumnImage(ctx, heroSlot(table, id), imageUrl, fetcher)).path;
}

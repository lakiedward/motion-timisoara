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

export type Resolver = (host: string, signal: AbortSignal) => Promise<string[]>;

export const resolveHost: Resolver = async (host, signal) => {
  const found = await Promise.allSettled([
    Deno.resolveDns(host, "A", { signal }),
    Deno.resolveDns(host, "AAAA", { signal }),
  ]);
  return found.flatMap((r) => (r.status === "fulfilled" ? r.value : []));
};

const TIMED_OUT = "Descărcarea pozei a durat prea mult (peste 10 secunde). Încearcă din nou sau dă altă adresă.";
const INTERRUPTED = "Descărcarea pozei s-a întrerupt. Încearcă din nou.";
const UNREACHABLE = "Nu am putut descărca poza de la adresa dată.";

/** Rejects when the deadline passes, whatever the promise is still waiting for (DNS, connect, read). */
function withDeadline<T>(work: Promise<T>, signal: AbortSignal): Promise<T> {
  if (signal.aborted) return Promise.reject(new ToolError(TIMED_OUT, "DOWNLOAD"));
  return new Promise<T>((resolve, reject) => {
    const stop = () => reject(new ToolError(TIMED_OUT, "DOWNLOAD"));
    signal.addEventListener("abort", stop, { once: true });
    work.then(
      (value) => {
        signal.removeEventListener("abort", stop);
        resolve(value);
      },
      (error) => {
        signal.removeEventListener("abort", stop);
        reject(error);
      },
    );
  });
}

/**
 * Resolves the host and refuses it when any of its addresses is not public.
 * Returns the checked address: the connection is opened to exactly this
 * address, so a second DNS answer can never redirect it.
 */
export async function resolvePublic(url: URL, resolve: Resolver, signal: AbortSignal): Promise<string> {
  let addresses: string[];
  try {
    addresses = await withDeadline(resolve(url.hostname, signal), signal);
  } catch (error) {
    if (error instanceof ToolError) throw error;
    addresses = [];
  }
  if (!addresses.length) throw new ToolError("Nu am găsit serverul de la adresa pozei.", "DOWNLOAD");
  if (addresses.some(isPrivateAddress)) throw new ToolError(PUBLIC_ONLY, "INVALID_URL");
  return addresses.find((a) => !a.includes(":")) ?? addresses[0];
}

/** Opens the request to one already checked address; the URL host is used only for TLS and the Host header. */
export type Transport = (url: URL, address: string, signal: AbortSignal) => Promise<Response>;

type Readable = { read(p: Uint8Array): Promise<number | null> };
type Conn = Readable & { write(p: Uint8Array): Promise<number>; close(): void };

const HEAD_MAX = 64 * 1024;
const CRLF2 = [13, 10, 13, 10];

function indexOfBytes(data: Uint8Array, needle: number[], from = 0): number {
  outer: for (let i = from; i <= data.length - needle.length; i++) {
    for (let j = 0; j < needle.length; j++) if (data[i + j] !== needle[j]) continue outer;
    return i;
  }
  return -1;
}

function join(parts: Uint8Array[], size: number): Uint8Array<ArrayBuffer> {
  const out = new Uint8Array(size);
  let at = 0;
  for (const part of parts) {
    out.set(part, at);
    at += part.length;
  }
  return out;
}

const invalid = () => new ToolError("Serverul pozei a trimis un răspuns pe care nu îl pot citi.", "DOWNLOAD");
const tooLarge = () => new ToolError("Poza are peste 8 MB.", "TOO_LARGE");

function dechunk(raw: Uint8Array): Uint8Array {
  const parts: Uint8Array[] = [];
  let size = 0;
  let at = 0;
  while (true) {
    const lineEnd = indexOfBytes(raw, [13, 10], at);
    if (lineEnd < 0) throw new ToolError(INTERRUPTED, "DOWNLOAD");
    const length = parseInt(new TextDecoder().decode(raw.subarray(at, lineEnd)).split(";")[0].trim(), 16);
    if (!Number.isInteger(length) || length < 0) throw invalid();
    if (length === 0) {
      // "0\r\n", optional trailers, then an empty line: without that end the
      // body may be cut, so it is refused rather than saved truncated.
      if (indexOfBytes(raw, CRLF2, lineEnd) < 0) throw new ToolError(INTERRUPTED, "DOWNLOAD");
      return join(parts, size);
    }
    at = lineEnd + 2;
    if (at + length + 2 > raw.length || raw[at + length] !== 13 || raw[at + length + 1] !== 10) {
      throw new ToolError(INTERRUPTED, "DOWNLOAD");
    }
    size += length;
    if (size > HERO_MAX_BYTES) throw tooLarge();
    parts.push(raw.subarray(at, at + length));
    at += length + 2;
  }
}

/**
 * Reads one HTTP/1.1 response (Connection: close). Redirects and errors come
 * back without a body; a 2xx body is read up to 8 MiB, with Content-Length
 * or chunked encoding.
 */
export async function readHttpResponse(conn: Readable): Promise<Response> {
  const buffer = new Uint8Array(64 * 1024);
  const read = async (): Promise<Uint8Array | null> => {
    let n: number | null;
    try {
      n = await conn.read(buffer);
    } catch {
      throw new ToolError(INTERRUPTED, "DOWNLOAD");
    }
    return n === null ? null : buffer.slice(0, n);
  };

  let head: Uint8Array<ArrayBuffer> = new Uint8Array(0);
  let end = -1;
  let statusLine = "";
  let lines: string[] = [];
  let status = 0;
  // Informational answers (100 Continue, 103 Early Hints) come before the
  // final one on the same connection; they are skipped.
  for (let informational = 0; ; informational++) {
    end = indexOfBytes(head, CRLF2);
    while (end < 0) {
      const chunk = await read();
      if (!chunk) throw new ToolError(INTERRUPTED, "DOWNLOAD");
      head = join([head, chunk], head.length + chunk.length);
      end = indexOfBytes(head, CRLF2, Math.max(0, head.length - chunk.length - 3));
      if (end < 0 && head.length > HEAD_MAX) throw invalid();
    }
    [statusLine, ...lines] = new TextDecoder().decode(head.subarray(0, end)).split("\r\n");
    status = Number(statusLine.match(/^HTTP\/1\.[01] (\d{3})/)?.[1]);
    if (!status || status < 100 || status > 599) throw invalid();
    if (status >= 200) break;
    if (informational >= 10) throw invalid();
    head = head.slice(end + 4);
  }
  const headers = new Headers();
  for (const line of lines) {
    const colon = line.indexOf(":");
    if (colon > 0) headers.append(line.slice(0, colon).trim(), line.slice(colon + 1).trim());
  }
  if (status < 200 || status > 299) return new Response(null, { status, headers });

  const chunked = /chunked/i.test(headers.get("transfer-encoding") ?? "");
  const declared = chunked ? null : headers.get("content-length");
  const expected = declared === null ? null : Number(declared);
  if (expected !== null && (!Number.isInteger(expected) || expected < 0)) throw invalid();
  if (expected !== null && expected > HERO_MAX_BYTES) throw tooLarge();
  const cap = chunked ? HERO_MAX_BYTES + 256 * 1024 : HERO_MAX_BYTES;

  const parts: Uint8Array[] = [head.subarray(end + 4)];
  let size = parts[0].length;
  while (expected === null || size < expected) {
    if (size > cap) throw tooLarge();
    const chunk = await read();
    if (!chunk) {
      if (expected !== null) throw new ToolError(INTERRUPTED, "DOWNLOAD");
      break;
    }
    parts.push(chunk);
    size += chunk.length;
  }
  if (size > cap) throw tooLarge();
  let body: Uint8Array = join(parts, size);
  if (expected !== null) body = body.subarray(0, expected);
  if (chunked) body = dechunk(body);
  return new Response(body.slice(), { status, headers });
}

export const pinnedTransport: Transport = async (url, address, signal) => {
  let conn: Conn | null = null;
  const close = () => {
    try {
      conn?.close();
    } catch {
      // already closed
    }
  };
  signal.addEventListener("abort", close, { once: true });
  try {
    // A connect or TLS handshake that finishes after the deadline is closed
    // at once and the request is never sent.
    const tcp = await Deno.connect({ hostname: address, port: url.port ? Number(url.port) : 443 });
    conn = tcp;
    if (signal.aborted) throw new ToolError(TIMED_OUT, "DOWNLOAD");
    const tls = await Deno.startTls(tcp, { hostname: url.hostname });
    conn = tls;
    // startTls only wraps the socket; the handshake would otherwise run on
    // the first write. It is completed here, so the deadline is checked
    // right before the request is written, never after it.
    await tls.handshake();
    if (signal.aborted) throw new ToolError(TIMED_OUT, "DOWNLOAD");
    const request = [
      `GET ${url.pathname || "/"}${url.search} HTTP/1.1`,
      `Host: ${url.host}`,
      "Accept: image/jpeg,image/png,image/webp",
      "Accept-Encoding: identity",
      "User-Agent: MotionRomania-MCP/1.0",
      "Connection: close",
      "",
      "",
    ].join("\r\n");
    let bytes = new TextEncoder().encode(request);
    while (bytes.length) bytes = bytes.subarray(await conn.write(bytes));
    return await readHttpResponse(conn);
  } finally {
    signal.removeEventListener("abort", close);
    close();
  }
};

const DRIVE_HOSTS = new Set(["drive.google.com", "docs.google.com"]);
const DRIVE_ID = /^[A-Za-z0-9_-]{10,}$/;
const DRIVE_KEY = /^[A-Za-z0-9_-]{1,200}$/;

/**
 * Public Google Drive links: /file/d/ID/view, /open?id=ID and /uc?id=ID all go
 * to the same direct download address, so every form behaves the same. The
 * resourcekey that older shared files need is kept.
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
  const direct = new URL("https://drive.usercontent.google.com/download");
  direct.searchParams.set("id", id);
  direct.searchParams.set("export", "download");
  const key = url.searchParams.get("resourcekey");
  if (key && DRIVE_KEY.test(key)) direct.searchParams.set("resourcekey", key);
  return direct;
}

function isGoogle(url: URL): boolean {
  const host = url.hostname.toLowerCase();
  return DRIVE_HOSTS.has(host) || host === "drive.usercontent.google.com";
}

export async function downloadImage(
  raw: string,
  transport: Transport = pinnedTransport,
  resolve: Resolver = resolveHost,
  timeoutMs = FETCH_TIMEOUT_MS,
): Promise<DownloadedImage> {
  let url = directDriveUrl(checkImageUrl(raw));
  const fromDrive = isGoogle(url);
  // One deadline for the whole download: DNS, connect, redirects and body.
  const signal = AbortSignal.timeout(timeoutMs);
  let response: Response | null = null;
  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    const address = await resolvePublic(url, resolve, signal);
    try {
      response = await withDeadline(transport(url, address, signal), signal);
    } catch (error) {
      if (error instanceof ToolError) throw error;
      throw new ToolError(signal.aborted ? TIMED_OUT : UNREACHABLE, "DOWNLOAD");
    }
    const location = REDIRECT_STATUSES.has(response.status) ? response.headers.get("location") : null;
    if (!location) break;
    await response.body?.cancel().catch(() => undefined);
    if (hop === MAX_REDIRECTS) {
      throw new ToolError("Adresa pozei redirecționează de prea multe ori.", "DOWNLOAD");
    }
    url = checkImageUrl(URL.canParse(location, url) ? new URL(location, url).href : location);
  }
  if (!response) throw new ToolError(UNREACHABLE, "DOWNLOAD");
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
    throw tooLarge();
  }
  const bytes = await withDeadline(readCapped(response.body), signal);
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
    throw new ToolError(INTERRUPTED, "DOWNLOAD");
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
  transport: Transport = pinnedTransport,
): Promise<ImageChange> {
  return writeColumnImage(ctx, slot, ctx.selectedImage ? ctx.selectedImage(imageUrl) : await downloadImage(imageUrl, transport));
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

/** Sets an offer hero; `warning` is set when the replaced file could not be removed. */
export async function setHeroFromUrl(
  ctx: ToolContext,
  table: HeroTarget,
  id: string,
  imageUrl: string,
  transport: Transport = pinnedTransport,
): Promise<{ path: string; warning?: string }> {
  const { path, oldFileRemoved } = await setColumnImage(ctx, heroSlot(table, id), imageUrl, transport);
  return oldFileRemoved ? { path } : { path, warning: FILE_LEFT };
}

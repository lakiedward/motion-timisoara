import type { ToolContext } from "../../mcp/context.ts";
import { ToolError, fromDb } from "../../mcp/lib/errors.ts";
import { dropIfUnused, HERO_MAX_BYTES, sniffImage, type HeroTarget } from "../../mcp/lib/hero.ts";

export type OperationContext = ToolContext & {
  verifyClaim?: (binding: {
    confirmationId: string; userId: string; clubId: string | null; version: string; tool: string;
  }) => Promise<boolean>;
  resolveFile?: (request: {
    fileId: string; userId: string; clubId: string | null; table: HeroTarget;
    id: string | null; purpose: "gallery" | "hero" | "rules";
  }) => Promise<{ file: File; consent?: boolean }>;
};

export async function digest(bytes: Uint8Array<ArrayBuffer>) {
  const hash = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
  return Array.from(hash, (n) => n.toString(16).padStart(2, "0")).join("");
}

export async function attachment(ctx: OperationContext, fileId: string, table: HeroTarget,
  id: string | null, purpose: "gallery" | "hero" | "rules") {
  const invalid = new ToolError("Alege din nou fișierul în Motion și verifică acordul pentru galerie.", "INVALID_FILE");
  if (!ctx.resolveFile) throw invalid;
  const { file, consent } = await ctx.resolveFile({ fileId, table, id, purpose, userId: ctx.userId, clubId: ctx.clubId });
  return validateSelection(file, purpose, consent);
}

export async function validateSelection(file: File, purpose: "gallery" | "hero" | "rules", consent?: boolean) {
  const invalid = new ToolError("Alege din nou fișierul în Motion și verifică acordul pentru galerie.", "INVALID_FILE");
  if (purpose === "gallery" && consent !== true) throw invalid;
  const pdf = purpose === "rules";
  if (!file.size || file.size > (pdf ? 10 * 1024 * 1024 : HERO_MAX_BYTES)) throw invalid;
  const bytes = new Uint8Array(await file.arrayBuffer());
  const image = sniffImage(bytes);
  if (pdf) {
    if (file.type !== "application/pdf" || !/\.pdf$/i.test(file.name) ||
      new TextDecoder().decode(bytes.slice(0, 5)) !== "%PDF-") throw invalid;
  } else if (!image || image.type !== file.type) throw invalid;
  const name = file.name.replace(/[\\/\p{Cc}\p{Cf}]/gu, "_").slice(-255);
  return { name, bytes, hash: await digest(bytes), image: image && { ...image, bytes } };
}

export async function writeRulesFile(ctx: ToolContext, table: HeroTarget, id: string,
  previous: string | null, file?: Awaited<ReturnType<typeof attachment>>) {
  const bucketName = ({ courses: "course-rules", camps: "camp-rules", activities: "activity-rules" })[table];
  const bucket = ctx.db.storage.from(bucketName);
  const path = file ? id + "/" + crypto.randomUUID() + ".pdf" : null;
  if (file && path) {
    const { error } = await bucket.upload(path, file.bytes, { contentType: "application/pdf", upsert: false });
    if (error) throw fromDb(error);
  }
  const query = ctx.db.from(table).update({
    rules_file_storage_path: path, rules_file_name: file?.name ?? null,
    rules_file_content_type: file ? "application/pdf" : null,
    rules_file_size_bytes: file?.bytes.length ?? null,
  }).eq("id", id);
  const { data, error } = await (previous === null ? query.is("rules_file_storage_path", null)
    : query.eq("rules_file_storage_path", previous)).select("id").maybeSingle();
  if (error || !data) {
    if (path) await dropIfUnused(ctx, bucketName, path, async () => {
      const current = await ctx.db.from(table).select("rules_file_storage_path").eq("id", id).single();
      return !!current.error || !current.data || current.data.rules_file_storage_path === path;
    });
    throw error ? fromDb(error) : new ToolError("Regulamentul s-a schimbat.", "CONFLICT");
  }
  if (previous) {
    try {
      if (!previous.startsWith(id + "/") || previous.includes("..")) throw new Error();
      const removed = await bucket.remove([previous]);
      if (removed.error || !removed.data?.length) throw new Error();
    } catch {
      return { id, warning: "Verifică eliminarea fișierului anterior." };
    }
  }
  return { id };
}

import { DatabaseSync } from "node:sqlite";
import { z } from "npm:zod@4.3.6";
import {
  type PrivateStore, type Selection, selectFile,
} from "../../supabase/functions/_shared/moti-agent/file-binding.ts";
import { checkActor, type OperationContext } from "../../supabase/functions/_shared/moti-agent/operations.ts";

type Actor = Pick<OperationContext, "userId" | "role" | "clubId">;

export function scope(actor: Actor) {
  return JSON.stringify([actor.userId, actor.role, actor.clubId]);
}

export function openLocal(path: string) {
  const db = new DatabaseSync(path);
  db.exec(`
    pragma foreign_keys=on;
    pragma secure_delete=on;
    pragma busy_timeout=2000;
    create table if not exists stage(
      ticket text primary key, actor text not null, expires integer not null,
      meta text not null, bytes blob not null, request_id text, unique(actor,request_id)
    ) strict;
    create table if not exists offers(
      id text primary key, actor text not null, target text not null,
      proposal text not null, revision integer not null default 0
    ) strict;
    create table if not exists saved(
      ticket text primary key, parent text not null references offers(id),
      purpose text not null, meta text not null, bytes blob not null, request_id text
    ) strict;
    create unique index if not exists one_cover on saved(parent,purpose) where purpose != 'gallery';
    create table if not exists claims(
      id text primary key, actor text not null, expires integer not null,
      preview text, receipt text
    ) strict;
  `);
  return db;
}

function scopedStore(db: DatabaseSync, ctx: OperationContext, requestId?: string): PrivateStore {
  checkActor(ctx);
  const actor = scope(ctx);
  return {
    insert(selection, bytes) {
      if (actor !== scope(selection)) throw Error("owner");
      db.prepare(`
        insert into stage select ?,?,?,?,?,? where not exists (
          select 1 from saved join offers on saved.parent=offers.id
          where actor=? and request_id=?
        ) on conflict(actor,request_id) do nothing
      `).run(selection.fileId, actor, selection.expiresAt, JSON.stringify(selection), bytes,
        requestId ?? null, actor, requestId ?? null);
      return Promise.resolve();
    },
    find(owner, ticket) {
      if (actor !== scope(owner)) return Promise.resolve(null);
      const row = db.prepare("select meta from stage where ticket=? and actor=? and expires>?")
        .get(ticket, actor, ctx.now().getTime());
      return Promise.resolve(row ? JSON.parse(String(row.meta)) as Selection : null);
    },
    read(selection) {
      if (actor !== scope(selection)) throw Error("owner");
      const row = db.prepare("select bytes from stage where ticket=? and actor=? and meta=? and expires>?")
        .get(selection.fileId, actor, JSON.stringify(selection), ctx.now().getTime());
      if (!(row?.bytes instanceof Uint8Array)) throw Error("unavailable");
      return Promise.resolve(new Blob([new Uint8Array(row.bytes)]));
    },
  };
}

export function localFiles(db: DatabaseSync, ctx: OperationContext): PrivateStore {
  return scopedStore(db, ctx);
}

export function purgeExpired(db: DatabaseSync, now: Date) {
  const time = now.getTime();
  if (!Number.isFinite(time)) throw Error("clock");
  db.prepare("delete from claims where expires<=? and receipt is null").run(time);
  return db.prepare("delete from stage where expires<=?").run(time).changes;
}

const fields = z.strictObject({
  accountId: z.uuid(),
  requestId: z.uuid().optional(),
  table: z.enum(["courses", "camps", "activities"]),
  id: z.uuid().optional(),
  purpose: z.enum(["hero", "gallery", "rules"]),
  consent: z.literal("true").optional(),
  file: z.instanceof(File),
});

async function readForm(request: Request) {
  const reader = request.body?.getReader();
  if (!reader) throw Error("missing body");
  const chunks: Uint8Array<ArrayBuffer>[] = [];
  let size = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > 10 * 1024 * 1024 + 16384) {
      await reader.cancel();
      throw Error("too large");
    }
    chunks.push(new Uint8Array(value));
  }
  return new Response(new Blob(chunks), { headers: request.headers }).formData();
}

export function selectionRoute(authenticate: (request: Request) => Promise<OperationContext | null>,
  db: DatabaseSync) {
  return async (request: Request) => {
    const fail = (status: number) => Response.json({ ok: false, error: {
      code: "INVALID_SELECTION", message: "Verifică fișierul și contul activ.",
    } }, { status });
    if (request.method !== "POST") return fail(405);
    const ctx = await authenticate(request);
    if (!ctx) return fail(401);
    if (!request.headers.get("content-type")?.startsWith("multipart/form-data;")) return fail(415);
    try {
      checkActor(ctx);
      const body = await readForm(request);
      for (const key of body.keys()) if (body.getAll(key).length !== 1) return fail(400);
      const { accountId, requestId, file, table, purpose, consent, id } = fields.parse(Object.fromEntries(body));
      if (accountId !== ctx.userId) return fail(403);
      if ((purpose === "gallery") !== !!consent) return fail(400);
      const store = scopedStore(db, ctx, requestId);
      const data = await selectFile(ctx, store, {
        file, table, purpose, id: id ?? null, ...(consent ? { consent: true } : {}),
      });
      if (requestId) {
        const row = db.prepare("select meta from stage where actor=? and request_id=? and expires>?")
          .get(scope(ctx), requestId, ctx.now().getTime());
        if (!row) return fail(409);
        const first = JSON.parse(String(row.meta)) as Selection;
        if (first.sha256 !== data.sha256 || first.id !== (id ?? null) || first.table !== table ||
          first.purpose !== purpose || first.name !== file.name.replace(/[\\/\p{Cc}\p{Cf}]/gu, "_").slice(-255) ||
          first.type !== file.type || !!first.consent !== !!consent) return fail(409);
        return Response.json({ ok: true, data: {
          fileId: first.fileId, expiresAt: first.expiresAt, sha256: first.sha256,
        } });
      }
      return Response.json({ ok: true, data });
    } catch {
      return fail(400);
    }
  };
}

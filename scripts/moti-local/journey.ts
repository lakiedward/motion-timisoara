import type { DatabaseSync } from "node:sqlite";
import { bindFiles } from "../../supabase/functions/_shared/moti-agent/file-binding.ts";
import { route } from "../../supabase/functions/_shared/moti-agent/offer-catalog.ts";
import {
  checkActor, type Draft, type OperationContext, type Prepared, prepareOperation,
} from "../../supabase/functions/_shared/moti-agent/operations.ts";
import { localFiles, scope } from "./store.ts";

type Receipt = { id: string; fileId: string; purpose: string };
const allowed = ["save_camp", "save_course", "save_activity", "add_gallery_photo", "set_rules_file"];

export function localJourney(db: DatabaseSync, session: OperationContext) {
  const ctx = { ...session };
  checkActor(ctx);
  const actor = scope(ctx);
  const store = localFiles(db, ctx);
  const now = () => ctx.now().getTime();

  async function prepare(input: Draft) {
    if (!allowed.includes(input.tool) || (input.tool.startsWith("save_") && input.args.intent !== "create")) {
      throw Error("unsupported");
    }
    const preview = await prepareOperation(bindFiles(ctx, store), input);
    const ticket = String(preview.draft.args.heroFileId ?? preview.draft.args.fileId);
    const selected = await store.find(ctx, ticket);
    if (!selected) throw Error("expired");
    const expiresAt = Math.min(now() + 300_000, selected.expiresAt);
    const confirmationId = crypto.randomUUID();
    db.prepare("insert into claims values(?,?,?,?,null)")
      .run(confirmationId, actor, expiresAt, JSON.stringify(preview));
    return { ...preview, confirmationId, expiresAt };
  }

  function claim(id: string) {
    const row = db.prepare("select * from claims where id=? and actor=?").get(id, actor);
    if (!row || (!row.receipt && !(Number(row.expires) > now()))) throw Error("invalid claim");
    return row;
  }

  function parent(id: string, table: string) {
    const row = db.prepare("select revision from offers where id=? and actor=? and target=?")
      .get(id, actor, table);
    if (!row) throw Error("foreign offer");
    return Number(row.revision);
  }

  async function confirm(confirmationId: string): Promise<Receipt> {
    const initial = claim(confirmationId);
    if (initial.receipt) return JSON.parse(String(initial.receipt));
    const { draft, version } = JSON.parse(String(initial.preview)) as Prepared;
    const { table, id } = route(draft);
    const revision = id ? parent(id, table) : null;
    const ticket = String(draft.args.heroFileId ?? draft.args.fileId);
    const purpose = !id ? "hero" : draft.tool === "set_rules_file" ? "rules" : "gallery";
    const selected = await store.find(ctx, ticket);
    if (!selected) throw Error("expired");
    const blob = await store.read(selected);
    const fresh = await prepareOperation(bindFiles(ctx, {
      ...store, read: () => Promise.resolve(blob),
    }), draft);
    if (fresh.version !== version) throw Error("stale");
    const bytes = new Uint8Array(await blob.arrayBuffer());
    db.exec("begin immediate");
    try {
      const current = claim(confirmationId);
      if (current.receipt) {
        db.exec("commit");
        return JSON.parse(String(current.receipt));
      }
      if (current.preview !== initial.preview || (id && parent(id, table) !== revision)) throw Error("stale");
      const offer = id ?? crypto.randomUUID();
      if (!id) {
        db.prepare("insert into offers(id,actor,target,proposal) values(?,?,?,?)")
          .run(offer, actor, table, JSON.stringify(draft));
      }
      if (purpose === "gallery" && Number(db.prepare(
        "select count(*) as n from saved where parent=? and purpose='gallery'",
      ).get(offer)?.n) >= 12) throw Error("full");
      const inserted = db.prepare(`
        insert into saved select ticket,?,?,meta,bytes,request_id from stage
        where ticket=? and actor=? and expires>? and meta=? and bytes=?
      `).run(offer, purpose, ticket, actor, now(), JSON.stringify(selected), bytes);
      if (inserted.changes !== 1) throw Error("selection changed");
      db.prepare("update offers set revision=revision+1 where id=?").run(offer);
      const result = { id: offer, fileId: ticket, purpose };
      db.prepare("update claims set receipt=?,preview=null where id=?")
        .run(JSON.stringify(result), confirmationId);
      db.exec("commit");
      return result;
    } catch (error) {
      db.exec("rollback");
      throw error;
    }
  }

  function reopen(id: string) {
    const offer = db.prepare("select proposal from offers where id=? and actor=?").get(id, actor);
    if (!offer) throw Error("foreign offer");
    const files = db.prepare("select ticket,purpose,bytes from saved where parent=? order by rowid").all(id);
    return { draft: JSON.parse(String(offer.proposal)) as Draft, files };
  }

  return { prepare, confirm, reopen };
}

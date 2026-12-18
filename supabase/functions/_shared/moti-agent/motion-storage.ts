import { z } from "npm:zod@4.3.6";
import {
  bindFiles,
  type PrivateStore,
  selectFile,
  type Selection,
} from "./file-binding.ts";
import { checkActor, type OperationContext } from "./operations.ts";
import { digest } from "./offer-files.ts";

const encoder = new TextEncoder();
function reject(): never {
  throw Error("INVALID_SELECTION");
}

export function motionStorage(
  ctx: OperationContext,
  key: CryptoKey,
  requestId?: string,
) {
  checkActor(ctx);
  const bucket = ctx.db.storage.from("moti-stage");
  const folder = [ctx.userId, ctx.role, ctx.clubId ?? ctx.userId].map((v, i) =>
    i === 1 ? v : z.uuid().parse(v)
  ).join("/");
  const path = (id: string) => folder + "/" + z.uuid().parse(id);
  async function load(id: string) {
    const { data, error } = await bucket.download(path(id));
    if (error || !data || data.size > 10502144) reject();
    const header = new Uint8Array(await data.slice(0, 36).arrayBuffer());
    const length = new DataView(header.buffer).getUint32(32);
    if (length > 16000 || data.size <= 36 + length) reject();
    const meta = await data.slice(36, 36 + length).arrayBuffer();
    if (!await crypto.subtle.verify("HMAC", key, header.slice(0, 32), meta)) {
      reject();
    }
    const record = JSON.parse(new TextDecoder().decode(meta)) as Selection;
    if (
      record.fileId !== id || record.userId !== ctx.userId ||
      record.clubId !== ctx.clubId ||
      record.role !== ctx.role || !(record.expiresAt > ctx.now().getTime())
    ) reject();
    return { record, blob: data.slice(36 + length) };
  }
  const blobs = new WeakMap<Selection, Blob>();
  const store: PrivateStore = {
    async insert(selection, bytes) {
      const fileId = requestId ?? selection.fileId;
      const record = { ...selection, fileId };
      const meta = encoder.encode(JSON.stringify(record));
      const tag = await crypto.subtle.sign("HMAC", key, meta);
      if (tag.byteLength !== 32 || meta.length > 16000) reject();
      const size = new DataView(new ArrayBuffer(4));
      size.setUint32(0, meta.length);
      const { error } = await bucket.upload(
        path(fileId),
        new Blob([tag, size, meta, bytes]),
        { contentType: "application/octet-stream", upsert: false },
      );
      if (error) {
        const previous = await load(fileId);
        if (
          JSON.stringify({
              ...previous.record,
              expiresAt: record.expiresAt,
            }) !== JSON.stringify(record) ||
          await digest(new Uint8Array(await previous.blob.arrayBuffer())) !==
            record.sha256
        ) reject();
        record.expiresAt = previous.record.expiresAt;
      }
      Object.assign(selection, record);
    },
    async find(_, id) {
      const { record, blob } = await load(id);
      blobs.set(record, blob);
      return record;
    },
    read(record) {
      return Promise.resolve(blobs.get(record) ?? reject());
    },
  };
  return {
    ctx: bindFiles(ctx, store),
    async select(input: Parameters<typeof selectFile>[2]) {
      const holder: Selection[] = [];
      await selectFile(ctx, {
        ...store,
        async insert(record, bytes) {
          await store.insert(record, bytes);
          holder.push(record);
        },
      }, input);
      const { fileId, sha256, expiresAt } = holder[0];
      return { fileId, sha256, expiresAt };
    },
    async purge() {
      const { data, error } = await bucket.list(folder, {
        limit: 100,
        sortBy: { column: "created_at", order: "asc" },
      });
      if (error || !data) reject();
      const paths = data.filter((x) =>
        z.uuid().safeParse(x.name).success &&
        Date.parse(x.created_at ?? "") + 900000 <= ctx.now().getTime()
      ).map((x) => path(x.name));
      if (!paths.length) return 0;
      const removed = await bucket.remove(paths);
      if (removed.error) reject();
      return removed.data?.length ?? 0;
    },
  };
}

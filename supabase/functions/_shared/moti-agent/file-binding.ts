import { z } from "npm:zod@4.3.6";
import { ToolError } from "../../mcp/lib/errors.ts";
import { checkActor, readOffers, type OperationContext } from "./operations.ts";
import { validateSelection } from "./offer-files.ts";

const destination = z.object({
  table: z.enum(["courses", "camps", "activities"]),
  id: z.uuid().nullable(),
  purpose: z.enum(["hero", "gallery", "rules"]),
  consent: z.literal(true).optional(),
}).strict();
type Destination = z.infer<typeof destination>;
type Owner = Pick<OperationContext, "userId" | "role" | "clubId">;
export type Selection = Owner & Destination & {
  fileId: string; sha256: string; expiresAt: number; name: string; type: string;
};

export interface PrivateStore {
  insert(selection: Selection, bytes: Uint8Array<ArrayBuffer>): Promise<void>;
  find(owner: Owner, fileId: string): Promise<Selection | null>;
  read(selection: Selection): Promise<Blob>;
}

function reject(): never {
  throw new ToolError("Fișier indisponibil. Alege-l din nou în Motion.", "INVALID_FILE");
}

function owner(ctx: OperationContext): Owner {
  checkActor(ctx);
  return { userId: ctx.userId, clubId: ctx.clubId, role: ctx.role };
}

export async function selectFile(ctx: OperationContext, store: PrivateStore,
  { file, ...input }: Destination & { file: File }) {
  const actor = owner(ctx);
  const target = destination.parse(input);
  if (target.id === null && target.purpose !== "hero") reject();
  if (target.id) {
    const kinds = { courses: "course", camps: "camp", activities: "activity" } as const;
    await readOffers(ctx, kinds[target.table], target.id);
  }
  const { bytes, hash, name } = await validateSelection(file, target.purpose, target.consent);
  const expiresAt = ctx.now().getTime() + 15 * 60_000;
  if (!Number.isFinite(expiresAt)) reject();
  const ticket = { fileId: crypto.randomUUID(), sha256: hash, expiresAt };
  await store.insert({ ...actor, ...target, ...ticket, name, type: file.type }, bytes);
  return ticket;
}

export function bindFiles(ctx: OperationContext, store: PrivateStore): OperationContext {
  const actor = owner(ctx);
  return {
    ...ctx,
    async resolveFile({ fileId, userId, clubId, table, id, purpose }) {
      if (userId !== actor.userId || clubId !== actor.clubId || !z.uuid().safeParse(fileId).success) reject();
      const record = await store.find({ ...actor }, fileId);
      if (!record || record.fileId !== fileId || record.userId !== userId ||
        record.role !== actor.role || record.clubId !== clubId || record.table !== table ||
        record.id !== id || record.purpose !== purpose || !Number.isFinite(record.expiresAt) ||
        !(record.expiresAt > ctx.now().getTime())) reject();
      const blob = await store.read(record);
      const file = new File([blob], record.name, { type: record.type });
      const { hash } = await validateSelection(file, purpose, record.consent);
      if (hash !== record.sha256 || !(record.expiresAt > ctx.now().getTime())) reject();
      return { file, consent: record.consent };
    },
  };
}

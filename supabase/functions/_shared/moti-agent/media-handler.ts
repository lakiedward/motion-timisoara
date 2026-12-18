import { z } from "npm:zod@4.3.6";
import { motionStorage } from "./motion-storage.ts";
import {
  checkActor,
  executeOperation,
  type OperationContext,
  type Prepared,
  prepareOperation,
} from "./operations.ts";
import { digest } from "./offer-files.ts";

type Row = Record<string, unknown>;
export type MediaSession = OperationContext & {
  payer: string;
  mediaState: (op: string, data: Row) => Promise<Row>;
};
const fields = z.strictObject({
  accountId: z.uuid(),
  requestId: z.uuid().optional(),
  table: z.enum(["courses", "camps", "activities"]),
  id: z.uuid().optional(),
  purpose: z.enum(["hero", "gallery", "rules"]),
  consent: z.literal("true").optional(),
  file: z.instanceof(File),
});

async function boundedBody(request: Request, limit: number) {
  const reader = request.body?.getReader();
  if (!reader) throw Error("missing body");
  const chunks: Uint8Array<ArrayBuffer>[] = [];
  let size = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > limit) {
      await reader.cancel();
      throw Error("too large");
    }
    chunks.push(new Uint8Array(value));
  }
  return new Response(new Blob(chunks), { headers: request.headers });
}

const base = z.strictObject({ accountId: z.uuid(), requestId: z.uuid() });
const media = z.strictObject({
  tool: z.enum(["add_gallery_photo", "set_rules_file"]),
  args: z.record(z.string(), z.unknown()),
});
const input = z.discriminatedUnion("action", [
  base.extend({ action: z.literal("prepare"), draft: media }),
  base.extend({
    action: z.enum(["confirm", "cancel"]),
    confirmationId: z.uuid(),
  }),
]);
const ok = (data: unknown) =>
  Response.json({ ok: true, data }, {
    headers: { "Cache-Control": "no-store" },
  });
const fail = (status: number, code: string) =>
  Response.json({
    ok: false,
    error: {
      code,
      message: "Verifică fișierul, contul și istoricul înainte de a reîncerca.",
    },
  }, { status });

export function createMediaHandler(
  deps: {
    enabled: () => boolean;
    authenticate: (r: Request) => Promise<MediaSession | null>;
    key: CryptoKey;
  },
) {
  return async (req: Request) => {
    try {
      const path = new URL(req.url).pathname;
      if (
        !deps.enabled() ||
        !["/moti-agent/files", "/moti-agent/media"].includes(path)
      ) return fail(404, "DISABLED");
      if (req.method !== "POST") return fail(405, "METHOD");
      const s = await deps.authenticate(req);
      if (!s) return fail(401, "AUTH");
      checkActor(s);
      if (s.payer !== (s.clubId ?? s.userId)) return fail(403, "ACCOUNT");
      if (path.endsWith("/files")) {
        if (
          !req.headers.get("content-type")?.startsWith("multipart/form-data;")
        ) return fail(415, "TYPE");
        const body = await (await boundedBody(req, 10 * 1024 * 1024 + 16384))
          .formData();
        for (const key of body.keys()) {
          if (body.getAll(key).length !== 1) return fail(400, "INVALID");
        }
        const { accountId, requestId, file, table, purpose, consent, id } =
          fields.parse(Object.fromEntries(body));
        if (accountId !== s.userId) return fail(403, "ACCOUNT");
        if ((purpose === "gallery") !== !!consent) {
          return fail(400, "INVALID_SELECTION");
        }
        return ok(
          await motionStorage(s, deps.key, requestId).select({
            file,
            table,
            purpose,
            id: id ?? null,
            ...(consent ? { consent: true } : {}),
          }),
        );
      }
      const raw = await (await boundedBody(req, 64000)).text();
      const b = input.parse(JSON.parse(raw));
      if (b.accountId !== s.userId) return fail(403, "ACCOUNT");
      const ctx = motionStorage(s, deps.key).ctx;
      const state = async (op: string, payload: Row = {}) => {
        const result = await s.mediaState(op, {
          requestId: b.requestId,
          ...payload,
        });
        if (result.error) throw Error("CONFLICT");
        return result;
      };
      if (b.action === "prepare") {
        await state("usage");
        const preview = await prepareOperation(ctx, b.draft);
        const hash = await digest(
          new TextEncoder().encode(JSON.stringify(preview)),
        );
        return ok({
          ...preview,
          ...await state("prepare", { digest: "media:" + hash, preview }),
        });
      }
      const key = { confirmationId: b.confirmationId };
      if (b.action === "cancel") {
        await state("cancel", key);
        return ok({ status: "cancelled" });
      }
      const claim = await state("confirm", key);
      if (claim.cached) {
        return (claim.cached as Row).status === "stale"
          ? fail(409, "STALE")
          : ok(claim.cached);
      }
      const preview = claim.preview as Prepared;
      if (!media.safeParse(preview?.draft).success) {
        return fail(409, "CONFLICT");
      }
      let outcome;
      try {
        outcome = await executeOperation(
          {
            ...ctx,
            verifyClaim: async (binding) => {
              if (
                binding.userId !== s.userId || binding.clubId !== s.clubId ||
                binding.version !== preview.version ||
                binding.tool !== preview.draft.tool ||
                binding.confirmationId !== b.confirmationId
              ) return false;
              return (await state("running", key)).running === true;
            },
          },
          preview,
          b.confirmationId,
        );
      } catch {
        await state("finish", { ...key, outcome: { status: "stale" } });
        return fail(409, "STALE");
      }
      try {
        await state("finish", { ...key, outcome });
      } catch {
        await state("finish", { ...key, outcome });
      }
      return ok(outcome);
    } catch (e) {
      return e instanceof z.ZodError || e instanceof SyntaxError
        ? fail(400, "INVALID")
        : fail(409, "CONFLICT");
    }
  };
}

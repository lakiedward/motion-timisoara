// deno-lint-ignore no-import-prefix -- same pinned npm dependency as MCP Edge tools
import { z } from "npm:zod@4.3.6";
import type {
  Draft,
  Meter,
  Outcome,
  Plan,
  PlanInput,
  Prepared,
} from "./contract.ts";
const draft = z.strictObject({
  tool: z.enum(["save_camp", "save_course", "save_activity"]),
  args: z.record(z.string(), z.unknown()),
});
const base = z.strictObject({ accountId: z.uuid(), requestId: z.uuid() });
const schema = z.discriminatedUnion("action", [
  base.extend({
    action: z.literal("plan"),
    message: z.string().trim().min(1).max(4000),
    context: z.array(z.string().max(2000)).max(12).default([]),
    draft: draft.optional(),
  }),
  base.extend({ action: z.literal("prepare"), draft }),
  base.extend({
    action: z.enum(["confirm", "cancel"]),
    confirmationId: z.uuid(),
  }),
  base.extend({ action: z.literal("memory.set"), locationId: z.uuid() }),
  base.extend({
    action: z.enum(["memory.get", "memory.delete", "history", "usage"]),
  }),
]);
type Row = Record<string, unknown>;
export type Session = {
  userId: string;
  role: string;
  payer: string;
  state: (op: string, data: Row) => Promise<Row>;
};
export type Operations<T> = {
  prepareOperation: (ctx: T, d: Draft) => Promise<Prepared>;
  executeOperation: (ctx: T, p: Prepared, id: string) => Promise<Outcome>;
};
type Deps<T extends Session> = {
  enabled: () => boolean;
  authenticate: (req: Request) => Promise<T | null>;
  plan?: (
    input: PlanInput,
    meter: Meter,
    session: Pick<T, "role">,
  ) => Promise<Plan>;
  operations?: Operations<T>;
  // The atomic route owns claim, write and receipt. Never fall back on error.
  atomic?: {
    prepareOperation: Operations<T>["prepareOperation"];
    confirm: (ctx: T, id: string) => Promise<Row>;
  };
};
export class Refusal extends Error {
  constructor(public code: string, public status = 409) {
    super(code);
  }
}
function fail(code: string, status: number) {
  return Response.json({
    ok: false,
    error: {
      code,
      message: code === "LIMIT"
        ? "Buget insuficient."
        : code === "PROTECTION_LIMIT"
        ? "Limita internă de protecție a fost atinsă."
        : "Cererea nu a putut fi finalizată. Verifică istoricul înainte de a reîncerca.",
    },
  }, { status });
}
async function hash(value: unknown) {
  const bytes = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(
      JSON.stringify(
        value,
        (_, v) =>
          v && typeof v === "object" && !Array.isArray(v)
            ? Object.fromEntries(
              Object.entries(v).sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0),
            )
            : v,
      ),
    ),
  );
  return Array.from(
    new Uint8Array(bytes),
    (b) => b.toString(16).padStart(2, "0"),
  ).join("");
}
export function createHandler<T extends Session>(deps: Deps<T>) {
  return async (req: Request) => {
    try {
      if (!deps.enabled()) return fail("DISABLED", 404);
      if (req.method !== "POST") return fail("METHOD", 405);
      const s = await deps.authenticate(req);
      if (!s) return fail("AUTH", 401);
      const raw = await req.text();
      if (raw.length > 64000) return fail("SIZE", 413);
      const parsed = schema.safeParse(
        await Promise.resolve().then(() => JSON.parse(raw)).catch(() => null),
      );
      if (!parsed.success) return fail("INVALID", 400);
      const b = parsed.data;
      if (s.userId !== b.accountId || !["COACH", "CLUB"].includes(s.role)) {
        return fail("ACCOUNT", 403);
      }
      const state = async (op: string, data: Row = {}) => {
        const row = await s.state(op, { requestId: b.requestId, ...data });
        if (row.error) {
          throw new Refusal(
            String(row.error),
            row.error === "LIMIT" || row.error === "PROTECTION_LIMIT"
              ? 429
              : row.error === "DENIED"
              ? 403
              : 409,
          );
        }
        return row;
      };
      const ok = (data: unknown) =>
        Response.json({ ok: true, data }, {
          headers: { "Cache-Control": "no-store" },
        });
      switch (b.action) {
        case "memory.set":
          return ok(await state(b.action, { locationId: b.locationId }));
        case "memory.get":
        case "memory.delete":
        case "usage":
        case "history":
          return ok(await state(b.action));
        case "cancel":
          return ok(
            await state("cancel", { confirmationId: b.confirmationId }),
          );
        case "plan": {
          if (!deps.plan) return fail("UNAVAILABLE", 503);
          const { locationId } = await state("memory.get");
          await state("plan", { digest: "once" });
          const open = new Set<string>();
          const meter: Meter = {
            async reserve(maxBani) {
              if (!Number.isSafeInteger(maxBani) || maxBani <= 0) {
                throw new Refusal("INVALID_COST");
              }
              const { id } = await state("reserve", { maxBani });
              if (typeof id !== "string") throw new Refusal("RESERVATION");
              open.add(id);
              return id;
            },
            async settle(id, actualBani, success) {
              if (
                (actualBani === null
                  ? success
                  : !Number.isSafeInteger(actualBani) || actualBani < 0) ||
                !open.delete(id)
              ) throw new Refusal("INVALID_COST");
              await state("settle", { id, actualBani, success });
            },
          };
          const result = await deps.plan(
            {
              message: b.message,
              context: b.context,
              draft: b.draft,
              locationId: typeof locationId === "string" ? locationId : null,
            },
            meter,
            { role: s.role },
          );
          if (result.drafts && result.draft) throw new Refusal("AMBIGUOUS");
          if (open.size) throw new Refusal("UNSETTLED");
          return ok({
            reply: result.reply,
            cancelled: result.cancelled === true || undefined,
            needsInput: result.needsInput === true || undefined,
            drafts: result.drafts
              ? z.array(draft).min(2).max(4).parse(result.drafts)
              : undefined,
            draft: result.draft ? draft.parse(result.draft) : undefined,
          });
        }
        case "prepare": {
          const args = b.draft.args;
          if ("pending" in args) return fail("INVALID", 400);
          if (
            !(args.intent === "create" && !("id" in args) &&
                z.uuid().safeParse(args.heroFileId).success ||
              args.intent === "update" && z.uuid().safeParse(args.id).success)
          ) return fail("INVALID", 400);
          const ops = deps.atomic ?? deps.operations;
          if (!ops) return fail("UNAVAILABLE", 503);
          await state("usage");
          const preview = await ops.prepareOperation(s, b.draft);
          const token = await state("prepare", {
            digest: await hash(preview),
            preview,
          });
          return ok({ ...preview, ...token });
        }
        case "confirm": {
          if (deps.atomic) {
            const out = await deps.atomic.confirm(s, b.confirmationId);
            if (out.error) return fail(String(out.error), 409);
            return ok(out);
          }
          if (!deps.operations) return fail("UNAVAILABLE", 503);
          const key = { confirmationId: b.confirmationId };
          const claim = await state("confirm", key);
          if (claim.cached) {
            if ((claim.cached as Row).status === "stale") {
              return fail("STALE", 409);
            }
            return ok(claim.cached);
          }
          const preview = claim.preview as Prepared;
          const fresh = await deps.operations.prepareOperation(
            s,
            preview.draft,
          );
          if (await hash(fresh) !== await hash(preview)) {
            await state("finish", { ...key, outcome: { status: "stale" } });
            return fail("STALE", 409);
          }
          // Never retry an uncertain write. A second caller can only read the recorded outcome.
          const outcome = await deps.operations.executeOperation(
            s,
            fresh,
            b.confirmationId,
          );
          await state("finish", { ...key, outcome });
          return ok(outcome);
        }
      }
    } catch (e) {
      return e instanceof Refusal
        ? fail(e.code, e.status)
        : fail("UNAVAILABLE", 503);
    }
  };
}

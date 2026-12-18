// deno-lint-ignore no-import-prefix -- pinned dependency shared with MCP
import { z } from "npm:zod@4.3.6";

export type Role = "COACH" | "CLUB";
export type Draft = {
  tool: "save_camp" | "save_course";
  args: Record<string, unknown>;
};
const text = z.string().trim().min(1);
const capacity = z.int().min(1).max(10000);
const money = z.int().min(0).max(99999999);
const components = z.array(
  z.strictObject({ name: text.max(120), amount: money }),
).min(1).max(20);
const common = {
  capacity,
  currency: z.enum(["RON", "EUR"]),
  description: text.max(5000),
};
const camp = z.strictObject({
  ...common,
  title: text.min(3).max(150),
  rules: text.max(20000),
  periodStart: z.iso.date(),
  periodEnd: z.iso.date(),
  locationText: text.max(300),
  depositMode: z.enum(["PERCENT", "FIXED", "OFF"]),
  depositValue: money,
  allowCash: z.boolean(),
  adultPrice: components,
  agePrices: z.array(
    z.strictObject({
      ageFrom: z.int().min(0).max(120),
      ageTo: z.int().min(0).max(120),
      components,
    }),
  ).min(1).max(20),
}).partial();
const time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);
const course = z.strictObject({
  ...common,
  name: text.min(2).max(120),
  pricePerSession: money,
  schedule: z.array(
    z.strictObject({ weekday: z.int().min(1).max(7), start: time, end: time }),
  ).min(1).max(7),
}).partial();
const fields = { save_camp: camp, save_course: course };
const refs = z.strictObject({
  id: z.uuid(),
  locationId: z.uuid(),
  sportId: z.uuid(),
  coachId: z.uuid(),
  heroImageUrl: z.url({ protocol: /^https$/ }),
}).partial();
const labels: Record<string, string> = {
  title: "titlul",
  periodStart: "prima zi",
  periodEnd: "ultima zi",
  agePrices: "vârstele și tarifele copiilor",
  adultPrice: "tariful adultului",
  name: "numele cursului",
  sportId: "sportul",
  locationId: "locația",
  coachId: "antrenorul",
  pricePerSession: "prețul pe ședință",
  schedule: "programul",
  heroImageUrl: "coperta",
  depositMode: "tipul avansului",
  depositValue: "valoarea avansului",
  currency: "moneda",
};

export function safeDraft(d: Draft) {
  const { id, locationId, sportId, coachId, heroImageUrl, ...data } = d.args;
  const local = refs.parse({ id, locationId, sportId, coachId, heroImageUrl });
  const present = Object.keys(local).filter((k) =>
    local[k as keyof typeof local] !== undefined
  );
  const args: Record<string, unknown> = fields[d.tool].parse(data);
  for (const key of ["description", "rules"]) {
    if (key in args) {
      present.push(key);
      delete args[key];
    }
  }
  return { tool: d.tool, args, present };
}

export const change = z.strictObject({
  tool: z.enum(["save_camp", "save_course"]),
  args: z.string().max(16000),
  usePreference: z.boolean(),
});
// A price without an age range is useful for a preview, never a default adult tariff.
function quotedPrices(message: string, currency: unknown) {
  const amounts = new Set<number>();
  for (
    const match of message.matchAll(
      /\b(\d{1,3}(?:\.\d{3})+|\d+)(?:,(\d{1,2}))?\s*(lei|ron|euro|eur)\b/gi,
    )
  ) {
    if ((/^eu/i.test(match[3]) ? "EUR" : "RON") === currency) {
      amounts.add(
        Number(match[1].replaceAll(".", "")) * 100 +
          Number((match[2] ?? "").padEnd(2, "0")),
      );
    }
  }
  if (/\bgratuit\w*/i.test(message)) amounts.add(0);
  return amounts;
}
export function propose(
  op: z.infer<typeof change>,
  role: Role,
  locationId: string | null,
  prior?: Draft,
  message = "",
) {
  if (prior && op.tool !== prior.tool) throw Error("wrong draft");
  const patch = fields[op.tool].parse(JSON.parse(op.args));
  const args: Record<string, unknown> = { ...prior?.args, ...patch };
  if ("locationText" in patch) delete args.locationId;
  if (
    op.usePreference && locationId && !args.locationText && !args.locationId &&
    !args.id
  ) args.locationId = locationId;
  const missing = op.tool === "save_camp"
    ? ["title", "periodStart", "periodEnd", "agePrices", "adultPrice"]
    : [
      "name",
      "sportId",
      "locationId",
      "pricePerSession",
      "schedule",
      ...(role === "CLUB" ? ["coachId"] : []),
    ];
  if (!args.id) missing.push("heroImageUrl");
  if (args.depositMode !== undefined || args.depositValue !== undefined) {
    missing.push("depositMode", "depositValue");
  }
  if (args.agePrices || args.adultPrice || args.pricePerSession !== undefined) {
    missing.push("currency");
  }
  const draft = { tool: op.tool, args };
  const notes: string[] = [];
  const quoted = quotedPrices(message, args.currency);
  if (
    "pricePerSession" in patch && patch.pricePerSession !== undefined &&
    !quoted.has(patch.pricePerSession)
  ) throw Error("unquoted price");
  if (op.tool === "save_camp") {
    const a = camp.parse(safeDraft(draft).args);
    const delta = camp.parse(patch);
    for (
      const fee of [
        ...(delta.agePrices ?? []).flatMap((row) => row.components),
        ...(delta.adultPrice ?? []),
      ]
    ) {
      if (!quoted.has(fee.amount)) throw Error("unquoted price");
    }
    if (
      delta.depositValue !== undefined && a.depositMode === "FIXED" &&
      !quoted.has(delta.depositValue)
    ) throw Error("unquoted deposit");
    if (
      delta.depositValue !== undefined && a.depositMode === "PERCENT" &&
      !Array.from(message.matchAll(/\b(\d+)\s*%/g)).some((m) =>
        Number(m[1]) === delta.depositValue
      )
    ) throw Error("unquoted percent");
    if (a.periodStart && a.periodEnd && a.periodEnd < a.periodStart) {
      throw Error("dates");
    }
    if (a.depositMode && a.depositValue !== undefined) {
      const n = a.depositValue;
      if (
        a.depositMode === "OFF"
          ? n !== 0
          : n === 0 || (a.depositMode === "PERCENT" && n >= 100)
      ) throw Error("deposit");
      if (a.currency && a.depositMode !== "OFF") {
        const totals = new Set(
          [
            ...(a.agePrices ?? []).map((row) => row.components),
            a.adultPrice ?? [],
          ].map((parts) => parts.reduce((s, p) => s + p.amount, 0)),
        );
        if (
          !a.agePrices && !a.adultPrice && a.depositMode === "PERCENT" &&
          quoted.size === 1
        ) {
          totals.add([...quoted][0]);
          notes.push(
            "Exemplu pentru tariful menționat, fără alocare pe vârste.",
          );
        }
        for (const total of totals) {
          if (!total) continue;
          const amount = a.depositMode === "PERCENT"
            ? Math.round(total * n / 100)
            : n;
          if (amount <= 0 || amount >= total) throw Error("deposit");
          notes.push(
            "Din " + total / 100 + " " + a.currency + ", avans " +
              amount / 100 + ", rest " + (total - amount) / 100 + ".",
          );
        }
      }
    }
  }
  const absent = missing.filter((k) => args[k] === undefined).map((k) =>
    labels[k]
  );
  return {
    draft,
    reply: [
      ...notes,
      absent.length
        ? "Ce alegi pentru " + absent.join(", ") + "?"
        : "Verifică propunerea înainte de confirmare.",
    ].join(" "),
  };
}

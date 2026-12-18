// deno-lint-ignore no-import-prefix -- pinned dependency shared with MCP
import { z } from "npm:zod@4.3.6";
import { change, type draftContext } from "./proposal.ts";

// The external pilot accepts only complete clauses. Do not redact free text
// and forward the remainder. Unknown input stops before reservation.
const fields = z.enum([
  "title",
  "name",
  "description",
  "rules",
  "periodStart",
  "periodEnd",
  "capacity",
  "currency",
  "agePrices",
  "adultPrice",
  "depositMode",
  "depositValue",
  "schedule",
  "pricePerSession",
  "activityDate",
  "startTime",
  "endTime",
  "price",
]);
const schema = z.strictObject({
  tool: change.shape.tool,
  intent: change.shape.intent,
  filled: z.array(fields).max(fields.options.length),
  capacity: z.int().min(1).max(10000).optional(),
  priceMinor: z.int().min(0).max(99999999).optional(),
  percent: z.int().min(1).max(99).optional(),
});
export type PrivateInput = z.infer<typeof schema>;
export function privateInput(
  message: string,
  draft?: ReturnType<typeof draftContext>,
): PrivateInput | undefined {
  const t = message.normalize("NFD").replace(/\p{M}/gu, "").trim()
    .toLowerCase();
  if (/[\r\n\t]/.test(t)) return;

  const head = /^(?:pregateste (?:un |o )?)?(curs|tabara|activitate)\b/.exec(t);
  if (!head) return;
  const tool = head[1] === "curs"
    ? "save_course"
    : head[1] === "tabara"
    ? "save_camp"
    : "save_activity";
  if (draft && draft.tool !== tool) return;
  let rest = head ? t.slice(head[0].length) : "";
  const take = (re: RegExp) => {
    const match = re.exec(rest);
    if (match) rest = rest.slice(match[0].length);
    return match;
  };
  if (tool === "save_course") take(/^ de (?:inot|tenis|fotbal|dans|baschet)\b/);
  const seats = take(/^(?:,? | cu )(\d{1,5}) (?:de )?locuri\b/);
  const money = take(
    /^(?:,? | la | de )(\d{1,3}(?:[. \u00a0\u202f]\d{3})+|\d{1,6})(?:,(\d{1,2}))? (?:de )?(?:lei|ron)\b/,
  );
  if (tool === "save_camp" && money) take(/^ adult si copil\b/);
  const deposit = tool === "save_camp"
    ? take(/^(?:,? | si | cu )avans (\d{1,2})%/)
    : null;
  if (tool === "save_course") {
    take(
      /^ (?:luni|marti|miercuri|joi|vineri|sambata|duminica) (?:[01]?\d|2[0-3])-(?:[01]?\d|2[0-3])\b/,
    );
    take(/^ la (?:locatia (?:obisnuita|preferata)|sala (?:mare|mica))\b/);
  }
  if (!/^[.!]?$/.test(rest)) return;
  const parsed = schema.safeParse({
    tool,
    intent: draft?.intent ?? "create",
    filled: fields.options.filter((k) => draft?.filled.includes(k)),
    ...(seats ? { capacity: Number(seats[1]) } : {}),
    ...(money
      ? {
        priceMinor: Number(money[1].replace(/[.\s]/g, "")) * 100 +
          Number((money[2] ?? "").padEnd(2, "0")),
      }
      : {}),
    ...(deposit ? { percent: Number(deposit[1]) } : {}),
  });
  return parsed.success ? parsed.data : undefined;
}

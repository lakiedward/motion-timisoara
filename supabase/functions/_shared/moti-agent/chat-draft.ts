export const OFFER_KINDS = ["course", "activity", "camp"] as const;
export type OfferKind = (typeof OFFER_KINDS)[number];

export const OFFER_PHASES = ["collecting", "ready_draft", "ready_camp"] as const;
export type OfferPhase = (typeof OFFER_PHASES)[number];

export const OFFER_CONFIRM_ACTIONS = ["create", "publish"] as const;
export type OfferConfirmAction = (typeof OFFER_CONFIRM_ACTIONS)[number];

export type ChatOfferDraft = {
  kind?: OfferKind;
  name?: string;
  description?: string;
  sport?: string;
  coach?: string;
  location?: string;
  capacity?: number;
  price?: number;
  adultPrice?: number;
  ageFrom?: number;
  ageTo?: number;
  startDate?: string;
  endDate?: string;
  weekday?: number;
  startTime?: string;
  endTime?: string;
  rules?: string;
};

export type ChatOfferAnswer =
  | { status: "proposal"; draft: ChatOfferDraft; note?: string }
  | { status: "confirm"; action: OfferConfirmAction }
  | { status: "help"; draft?: ChatOfferDraft }
  | {
    status: "form" | "clarify" | "stopped";
    draft?: ChatOfferDraft;
    reply: string;
  }
  | { status: "cancelled" };

export const CAPACITY_MAX = 2_147_483_647;
export const AMOUNT_MAX_BANI = 9_007_199_254_740_991n;
export const AGE_MAX = 25;
export const CHAT_TEXT_LIMITS = {
  name: 120,
  location: 120,
  description: 2000,
  sport: 80,
  coach: 120,
  rules: 8000,
} as const;

const SINGLE_LINE_FIELDS = ["name", "location", "sport", "coach"] as const;
const MULTI_LINE_FIELDS = ["description", "rules"] as const;
const ALLOWED_DRAFT_KEYS = new Set<string>([
  "kind",
  ...SINGLE_LINE_FIELDS,
  ...MULTI_LINE_FIELDS,
  "capacity",
  "price",
  "adultPrice",
  "ageFrom",
  "ageTo",
  "startDate",
  "endDate",
  "weekday",
  "startTime",
  "endTime",
]);
const CLOCK_RE = /^([01]\d|2[0-3]):[0-5]\d$/;
const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const SINGLE_CONTROL_RE = /\p{C}/u;
const MULTI_CONTROL_RE = /[^\P{Cc}\n\r\t]/u;

export const isRecord = (v: unknown): v is Record<string, unknown> =>
  !!v && typeof v === "object" && !Array.isArray(v);

export const isOfferKind = (v: unknown): v is OfferKind =>
  typeof v === "string" && (OFFER_KINDS as readonly string[]).includes(v);

export function readOfferPhase(value: unknown): OfferPhase | null {
  return typeof value === "string" &&
      (OFFER_PHASES as readonly string[]).includes(value)
    ? value as OfferPhase
    : null;
}

export function parseScaledAmount(raw: string): number | null {
  const normalized = raw.trim().replace(",", ".");
  if (!/^\d+(?:\.\d{1,2})?$/.test(normalized)) return null;
  const [whole, fraction = ""] = normalized.split(".");
  const bani = BigInt(whole) * 100n + BigInt(fraction.padEnd(2, "0"));
  if (bani < 0n || bani > AMOUNT_MAX_BANI) return null;
  const value = Number(bani) / 100;
  return Number.isFinite(value) && value >= 0 ? (value === 0 ? 0 : value) : null;
}

export function isValidAmount(value: unknown): value is number {
  if (typeof value !== "number" || !Number.isFinite(value) || value < 0) {
    return false;
  }
  return parseScaledAmount(String(value === 0 ? 0 : value)) !== null;
}

export function isValidIsoDate(value: unknown): value is string {
  if (typeof value !== "string" || !ISO_DATE_RE.test(value)) return false;
  const [y, m, d] = value.split("-").map(Number);
  const parsed = new Date(Date.UTC(y, m - 1, d));
  return Number.isFinite(parsed.getTime()) &&
    parsed.getUTCFullYear() === y &&
    parsed.getUTCMonth() === m - 1 &&
    parsed.getUTCDate() === d;
}

export function isValidClock(value: unknown): value is string {
  return typeof value === "string" && CLOCK_RE.test(value);
}

export function parseOfferDate(raw: string): string | null {
  const parts = raw.trim().split(/[-./]/);
  if (parts.length !== 3 || !parts.every((p) => /^\d+$/.test(p))) return null;
  if (parts[0].length !== 4) parts.reverse();
  if (parts[0].length !== 4 || parts[1].length > 2 || parts[2].length > 2) {
    return null;
  }
  const iso = `${parts[0]}-${parts[1].padStart(2, "0")}-${
    parts[2].padStart(2, "0")
  }`;
  return isValidIsoDate(iso) ? iso : null;
}

export function normalizeClock(hour: string, minute = "00"): string | null {
  if (!/^\d{1,2}$/.test(hour) || !/^\d{2}$/.test(minute)) return null;
  const candidate = `${hour.padStart(2, "0")}:${minute}`;
  return isValidClock(candidate) ? candidate : null;
}

export function formatRon(value: number): string {
  if (Number.isInteger(value)) return `${value} lei`;
  return `${value.toFixed(2).replace(".", ",")} lei`;
}

export function readChatDraft(value: unknown): ChatOfferDraft | null {
  if (!isRecord(value)) return null;
  const draft: ChatOfferDraft = {};
  for (const [key, item] of Object.entries(value)) {
    if (!ALLOWED_DRAFT_KEYS.has(key) || item === undefined) return null;
    if (key === "kind") {
      if (!isOfferKind(item)) return null;
      draft.kind = item;
    } else if ((SINGLE_LINE_FIELDS as readonly string[]).includes(key)) {
      const k = key as (typeof SINGLE_LINE_FIELDS)[number];
      if (
        typeof item !== "string" || !item.trim() ||
        item.trim().length > CHAT_TEXT_LIMITS[k] ||
        SINGLE_CONTROL_RE.test(item)
      ) return null;
      draft[k] = item.trim();
    } else if ((MULTI_LINE_FIELDS as readonly string[]).includes(key)) {
      const k = key as (typeof MULTI_LINE_FIELDS)[number];
      if (
        typeof item !== "string" || !item.trim() ||
        item.trim().length > CHAT_TEXT_LIMITS[k] ||
        MULTI_CONTROL_RE.test(item)
      ) return null;
      draft[k] = item.trim();
    } else if (key === "capacity") {
      if (
        typeof item !== "number" || !Number.isInteger(item) ||
        item < 1 || item > CAPACITY_MAX
      ) return null;
      draft.capacity = item;
    } else if (key === "price" || key === "adultPrice") {
      if (!isValidAmount(item)) return null;
      draft[key] = item === 0 ? 0 : item;
    } else if (key === "ageFrom" || key === "ageTo") {
      if (
        typeof item !== "number" || !Number.isInteger(item) ||
        item < 0 || item > AGE_MAX
      ) return null;
      draft[key] = item;
    } else if (key === "weekday") {
      if (
        typeof item !== "number" || !Number.isInteger(item) ||
        item < 1 || item > 7
      ) return null;
      draft.weekday = item;
    } else if (key === "startDate" || key === "endDate") {
      if (!isValidIsoDate(item)) return null;
      draft[key] = item;
    } else if (key === "startTime" || key === "endTime") {
      if (!isValidClock(item)) return null;
      draft[key] = item;
    }
  }
  if (
    draft.ageFrom !== undefined && draft.ageTo !== undefined &&
    draft.ageFrom > draft.ageTo
  ) return null;
  if (
    draft.startDate !== undefined && draft.endDate !== undefined &&
    draft.endDate < draft.startDate
  ) return null;
  if (
    draft.startTime !== undefined && draft.endTime !== undefined &&
    draft.endTime <= draft.startTime
  ) return null;
  return draft;
}

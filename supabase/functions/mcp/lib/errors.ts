export class ToolError extends Error {
  constructor(message: string, readonly code = "TOOL_ERROR", readonly data?: Record<string, unknown>) {
    super(message);
  }
}

export type DbError = { code?: string; message?: string; details?: string | null; hint?: string | null };

export const NOT_FOUND = "Nu am găsit elementul sau nu ai acces la el.";
export const GENERIC = "Operația nu a reușit. Încearcă din nou.";
// Accounts are free since 2026-12-14 (migration 00163): the database no longer raises these two
// codes. The texts stay neutral, without plans or subscriptions, in case an older database answers.
export const COACH_LIMIT = "Clubul nu poate adăuga acum antrenori.";
export const ACCESS_INACTIVE = "Contul nu are acces acum la această acțiune. Încearcă din nou mai târziu.";

export function fromDb(error: DbError | null | undefined, fallback = GENERIC): ToolError {
  if (!error) return new ToolError(fallback);
  const code = error.code ?? "";
  const text = `${error.message ?? ""} ${error.details ?? ""}`;
  if (text.includes("COACH_LIMIT_REACHED")) {
    return new ToolError(COACH_LIMIT, "COACH_LIMIT_REACHED");
  }
  if (text.includes("SUBSCRIPTION_INACTIVE")) {
    return new ToolError(ACCESS_INACTIVE, "SUBSCRIPTION_INACTIVE");
  }
  if (error.hint === "capacity_below_enrolled") {
    return new ToolError(error.message ?? fallback, "CAPACITY_BELOW_ENROLLED", JSON.parse(error.details ?? "{}"));
  }
  if (["42501", "P0001", "23514", "22023"].includes(code) && isRomanian(error.message)) {
    return new ToolError(error.message!.trim(), error.hint && /^[a-z_]+$/.test(error.hint) ? error.hint.toUpperCase() : "RULE");
  }
  if (code === "PGRST116" || code === "42501" || code === "22P02") return new ToolError(NOT_FOUND, "NOT_FOUND");
  if (code === "23503") return new ToolError("Elementul are date legate (înscrieri, prezențe, plăți sau oferte) și nu poate fi șters.", "HAS_HISTORY");
  if (code === "23505") return new ToolError("Există deja un element cu aceste date.", "DUPLICATE");
  if (code === "23514" || code === "23P01") return new ToolError("Datele nu respectă regulile ofertei (verifică vârstele, prețurile și intervalele).", "INVALID");
  return new ToolError(fallback);
}

const ROMANIAN_WORDS = /\b(nu|este|sunt|sau|și|ai|poți|trebuie|clubul|tabăra|tabara|cursul|locația|copilul|prețul|pretul|suma)\b/i;

export function isRomanian(message: string | undefined): boolean {
  if (!message || message.length > 500) return false;
  return /[ăâîșțĂÂÎȘȚ]/.test(message) || ROMANIAN_WORDS.test(message);
}

export function required<T>(value: T | null | undefined, message = NOT_FOUND): T {
  if (value === null || value === undefined) throw new ToolError(message, "NOT_FOUND");
  return value;
}

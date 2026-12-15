import {
  type AnafCompany,
  type CompanyLookup,
  isValidCui,
  normalizeCui,
} from "../_shared/company-cui.ts";

export type CreateOwnClubRequest = {
  clubName: string;
  phone: string;
  companyCui: string;
  clubCity: string | null;
  sportIds: string[];
};

export type CreateOwnClubFailure =
  | "UNAUTHORIZED"
  | "INVALID_REQUEST"
  | "PROFILE_NOT_FOUND"
  | "PROFILE_DISABLED"
  | "ROLE_NOT_ELIGIBLE"
  | "CLUB_ALREADY_OWNED"
  | "CUI_NOT_FOUND"
  | "CUI_DEREGISTERED"
  | "CUI_INACTIVE"
  | "SERVER_ERROR";

const FAILURES: Record<CreateOwnClubFailure, [number, string]> = {
  UNAUTHORIZED: [401, "Sesiunea a expirat. Autentifică-te din nou."],
  INVALID_REQUEST: [400, "Verifică datele clubului."],
  PROFILE_NOT_FOUND: [403, "Contul tău nu a fost găsit."],
  PROFILE_DISABLED: [403, "Contul tău este dezactivat."],
  ROLE_NOT_ELIGIBLE: [
    403,
    "Doar un cont de antrenor își poate crea clubul propriu.",
  ],
  CLUB_ALREADY_OWNED: [409, "Contul tău are deja un club."],
  CUI_NOT_FOUND: [422, "CUI-ul nu apare în registrul ANAF."],
  CUI_DEREGISTERED: [422, "Firma cu acest CUI este radiată."],
  CUI_INACTIVE: [422, "Firma cu acest CUI este inactivă la ANAF."],
  SERVER_ERROR: [500, "Nu am putut crea clubul. Încearcă din nou."],
};

const RPC_FAILURES: readonly CreateOwnClubFailure[] = [
  "INVALID_REQUEST",
  "PROFILE_NOT_FOUND",
  "PROFILE_DISABLED",
  "ROLE_NOT_ELIGIBLE",
  "CLUB_ALREADY_OWNED",
];

const LOOKUP_FAILURE: Partial<
  Record<CompanyLookup["status"], CreateOwnClubFailure>
> = {
  not_found: "CUI_NOT_FOUND",
  deregistered: "CUI_DEREGISTERED",
  inactive: "CUI_INACTIVE",
};

const PAYLOAD_KEYS = ["clubName", "phone", "companyCui", "clubCity", "sportIds"];
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function createOwnClubFailure(code: CreateOwnClubFailure): Response {
  const [status, error] = FAILURES[code];
  return Response.json({ code, error }, { status });
}

export function rpcFailure(message: string | null | undefined): CreateOwnClubFailure {
  const code = RPC_FAILURES.find((known) => known === message?.trim());
  return code ?? "SERVER_ERROR";
}

function trimmed(value: unknown, min: number, max: number): string | null {
  if (typeof value !== "string") return null;
  const text = value.trim();
  return text.length >= min && text.length <= max ? text : null;
}

export function parseCreateOwnClub(value: unknown): CreateOwnClubRequest | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const input = value as Record<string, unknown>;
  if (Object.keys(input).some((key) => !PAYLOAD_KEYS.includes(key))) return null;
  const clubName = trimmed(input.clubName, 2, 200);
  const phone = typeof input.phone === "string"
    ? input.phone.replace(/[\s.-]/g, "")
    : "";
  const companyCui = typeof input.companyCui === "string"
    ? normalizeCui(input.companyCui)
    : "";
  const city = input.clubCity === undefined || input.clubCity === null
    ? null
    : trimmed(input.clubCity, 0, 120);
  const sportIds = input.sportIds === undefined ? [] : input.sportIds;
  if (
    !clubName || !/^\+?[0-9]{8,15}$/.test(phone) || !isValidCui(companyCui) ||
    (input.clubCity !== undefined && input.clubCity !== null &&
      city === null) ||
    !Array.isArray(sportIds) || sportIds.length > 50 ||
    !sportIds.every((id) => typeof id === "string" && UUID.test(id))
  ) {
    return null;
  }
  return {
    clubName,
    phone,
    companyCui,
    clubCity: city || null,
    sportIds: [...new Set(sportIds as string[])],
  };
}

export type OwnClubRecord = {
  userId: string;
  email: string | null;
  payload: CreateOwnClubRequest;
  company: AnafCompany | null;
};

export type CreateOwnClubDependencies = {
  getCaller: (
    token: string,
  ) => Promise<{ id: string; email: string | null } | null>;
  checkEligibility: (userId: string) => Promise<CreateOwnClubFailure | null>;
  lookupCompany: (cui: string) => Promise<CompanyLookup>;
  createOwnClub: (
    record: OwnClubRecord,
  ) => Promise<{ clubId: string; clubName: string } | { error: CreateOwnClubFailure }>;
};

export function createOwnClubHandler(dependencies: CreateOwnClubDependencies) {
  return async (request: Request): Promise<Response> => {
    if (request.method !== "POST") {
      return Response.json({ error: "Metodă neacceptată." }, { status: 405 });
    }
    try {
      const token = /^Bearer\s+(\S+)$/i.exec(
        request.headers.get("Authorization") ?? "",
      )?.[1];
      if (!token) return createOwnClubFailure("UNAUTHORIZED");
      const caller = await dependencies.getCaller(token);
      if (!caller) return createOwnClubFailure("UNAUTHORIZED");

      let value: unknown;
      try {
        value = await request.json();
      } catch {
        return createOwnClubFailure("INVALID_REQUEST");
      }
      const payload = parseCreateOwnClub(value);
      if (!payload) return createOwnClubFailure("INVALID_REQUEST");

      const ineligible = await dependencies.checkEligibility(caller.id);
      if (ineligible) return createOwnClubFailure(ineligible);

      const lookup = await dependencies.lookupCompany(payload.companyCui);
      const lookupFailure = LOOKUP_FAILURE[lookup.status];
      if (lookupFailure) return createOwnClubFailure(lookupFailure);
      const company = lookup.status === "found" ? lookup.company : null;

      const created = await dependencies.createOwnClub({
        userId: caller.id,
        email: caller.email,
        payload,
        company,
      });
      if ("error" in created) return createOwnClubFailure(created.error);
      return Response.json({
        clubId: created.clubId,
        clubName: created.clubName,
        companyVerified: company !== null,
      });
    } catch {
      return createOwnClubFailure("SERVER_ERROR");
    }
  };
}

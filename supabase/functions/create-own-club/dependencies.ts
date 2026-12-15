import type { CompanyLookup } from "../_shared/company-cui.ts";
import {
  type CreateOwnClubDependencies,
  type OwnClubRecord,
  rpcFailure,
} from "./contract.ts";

type DatabaseError = { message: string; code?: string };
type Lookup<T> = { data: T | null; error: DatabaseError | null };
type ProfileRow = {
  role?: string | null;
  enabled?: boolean | null;
  deleted_at?: string | null;
};

export type CreateOwnClubClient = {
  auth: {
    getUser: (token: string) => Promise<{
      data: { user: { id: string; email?: string | null } | null };
      error: DatabaseError | null;
    }>;
  };
  from: (table: string) => {
    select: (columns: string) => {
      eq: (column: string, value: string) => {
        maybeSingle: () => PromiseLike<Lookup<ProfileRow & { id?: string }>>;
      };
    };
  };
  rpc: (
    name: string,
    args: Record<string, unknown>,
  ) => PromiseLike<Lookup<unknown>>;
};

export function ownClubArguments(record: OwnClubRecord) {
  return {
    p_user_id: record.userId,
    p_name: record.payload.clubName,
    p_city: record.payload.clubCity,
    p_phone: record.payload.phone,
    p_email: record.email,
    p_company_cui: record.payload.companyCui,
    p_company_name: record.company?.name ?? null,
    p_company_address: record.company?.address ?? null,
    p_company_reg_number: record.company?.regNumber ?? null,
    p_anaf_checked_name: record.company?.name ?? null,
    p_sport_ids: record.payload.sportIds,
  };
}

export function createOwnClubDependencies(
  client: CreateOwnClubClient,
  lookupCompany: (cui: string) => Promise<CompanyLookup>,
): CreateOwnClubDependencies {
  return {
    getCaller: async (token) => {
      const { data, error } = await client.auth.getUser(token);
      if (error || !data.user) return null;
      return { id: data.user.id, email: data.user.email ?? null };
    },
    checkEligibility: async (userId) => {
      const { data: profile, error } = await client.from("profiles")
        .select("role,enabled,deleted_at").eq("id", userId).maybeSingle();
      if (error) throw new Error("Caller profile lookup failed");
      if (!profile) return "PROFILE_NOT_FOUND";
      if (profile.enabled !== true || profile.deleted_at !== null) {
        return "PROFILE_DISABLED";
      }
      if (profile.role !== "COACH") return "ROLE_NOT_ELIGIBLE";
      const { data: club, error: clubError } = await client.from("clubs")
        .select("id").eq("owner_user_id", userId).maybeSingle();
      if (clubError) throw new Error("Owned club lookup failed");
      return club ? "CLUB_ALREADY_OWNED" : null;
    },
    lookupCompany,
    createOwnClub: async (record) => {
      const { data, error } = await client.rpc(
        "create_own_club",
        ownClubArguments(record),
      );
      if (error) return { error: rpcFailure(error.message) };
      const result = data as { clubId?: unknown; clubName?: unknown } | null;
      if (
        typeof result?.clubId !== "string" ||
        typeof result.clubName !== "string"
      ) {
        return { error: "SERVER_ERROR" };
      }
      return { clubId: result.clubId, clubName: result.clubName };
    },
  };
}

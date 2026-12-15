import { withCors } from "../_shared/cors.ts";
import { supabaseAdmin } from "../_shared/supabase.ts";
import { lookupAnafCompany } from "../_shared/company-cui.ts";
import { createOwnClubHandler } from "./contract.ts";
import {
  createOwnClubDependencies,
  type CreateOwnClubClient,
} from "./dependencies.ts";

const client: CreateOwnClubClient = {
  auth: supabaseAdmin.auth,
  from: (table) =>
    supabaseAdmin.from(table) as unknown as ReturnType<
      CreateOwnClubClient["from"]
    >,
  rpc: (name, args) => supabaseAdmin.rpc(name, args),
};

Deno.serve(withCors(createOwnClubHandler(createOwnClubDependencies(
  client,
  async (cui) => {
    const result = await lookupAnafCompany(cui, async (url, init) => {
      try {
        const response = await fetch(url, init);
        if (!response.ok) {
          console.warn("create-own-club: ANAF HTTP", response.status);
        }
        return response;
      } catch (error) {
        console.error("create-own-club: ANAF fetch failed:", String(error));
        throw error;
      }
    });
    console.log("create-own-club: ANAF lookup", result.status);
    return result;
  },
))));

import { readCover } from "./read.ts";
Deno.serve((req) =>
  readCover(
    req,
    Deno.env.get("SUPABASE_URL")!,
    Deno.env.get("SUPABASE_ANON_KEY")!,
  )
);

import { serve } from "https://deno.land/std@0.177.0/http/server.ts";
import { supabaseAdmin } from "../_shared/supabase.ts";
import { isServiceCaller } from "../purge-expired-media/auth.ts";
import { cleanDeletedFiles } from "./clean.ts";

serve(async (req: Request) => {
  if (req.method !== "POST") return Response.json({ error: "Method not allowed" }, { status: 405 });
  if (!isServiceCaller(req.headers.get("Authorization"), Deno.env.get("SUPABASE_SERVICE_ROLE_KEY"))) {
    return Response.json({ error: "Forbidden" }, { status: 403 });
  }
  try {
    const result = await cleanDeletedFiles({
      async next() {
        const { data, error } = await supabaseAdmin.rpc("next_files_to_clean", { p_limit: 100 });
        if (error || !data) throw new Error("READ");
        return data;
      },
      async remove(bucket, names) {
        const { error } = await supabaseAdmin.storage.from(bucket).remove(names);
        if (error) throw new Error("REMOVE");
      },
    });
    return Response.json(result, { status: result.finished ? 200 : 500 });
  } catch {
    console.error("clean-deleted-files failed");
    return Response.json({ error: "Files could not be removed" }, { status: 500 });
  }
});

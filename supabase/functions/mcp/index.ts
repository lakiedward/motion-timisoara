import { createHandler } from "./server.ts";
import { allTools } from "./tools/index.ts";

const supabaseUrl = Deno.env.get("SUPABASE_URL")!.replace(/\/$/, "");

Deno.serve(createHandler({
  resourceUrl: Deno.env.get("MCP_RESOURCE_URL") ?? `${supabaseUrl}/functions/v1/mcp`,
  authorizationServer: Deno.env.get("MCP_AUTH_ISSUER") ?? `${supabaseUrl}/auth/v1`,
  siteUrl: Deno.env.get("MOTION_SITE_URL") ?? "https://motionromania.ro",
  tools: allTools,
}));

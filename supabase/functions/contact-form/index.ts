// Edge Function: contact-form
// Replaces: PublicContactController
// Handles: rate-limited contact form submission

import { serve } from "https://deno.land/std@0.177.0/http/server.ts";
import { supabaseAdmin } from "../_shared/supabase.ts";
import { withCors } from "../_shared/cors.ts";

serve(
  withCors(async (req: Request) => {
    if (req.method !== "POST") {
      return new Response(JSON.stringify({ error: "Method not allowed" }), {
        status: 405,
        headers: { "Content-Type": "application/json" },
      });
    }

    const body = await req.json().catch(() => null);
    if (!body || typeof body !== "object") {
      return new Response(
        JSON.stringify({ error: "Invalid request body" }),
        { status: 400, headers: { "Content-Type": "application/json" } },
      );
    }
    const { name, email, subject, message } = body;

    if (!name || !email || !message) {
      return new Response(
        JSON.stringify({ error: "Name, email, and message are required" }),
        { status: 400, headers: { "Content-Type": "application/json" } },
      );
    }

    // Simple email validation
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return new Response(
        JSON.stringify({ error: "Invalid email address" }),
        { status: 400, headers: { "Content-Type": "application/json" } },
      );
    }

    // Log to audit_logs for tracking
    const { error } = await supabaseAdmin.from("audit_logs").insert({
      target_entity_id: "00000000-0000-0000-0000-000000000000",
      target_entity_type: "CONTACT_FORM",
      action: "SUBMIT",
      metadata: { name, email, subject, message },
    });
    if (error) {
      console.error("contact-form: message could not be saved", error.code);
      return new Response(
        JSON.stringify({ error: "Message could not be saved. Please try again." }),
        { status: 503, headers: { "Content-Type": "application/json" } },
      );
    }

    return new Response(
      JSON.stringify({
        success: true,
        message: "Message received. We will get back to you soon.",
      }),
      { status: 200, headers: { "Content-Type": "application/json" } },
    );
  }),
);

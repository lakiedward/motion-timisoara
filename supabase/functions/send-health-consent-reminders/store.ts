import type { SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2";
import { type Claim, MAX_ATTEMPTS, type PendingChild, type ReminderStore } from "./run.ts";

const STALE_PENDING_MS = 60 * 60 * 1000;

function fail(action: string, error: { message: string } | null) {
  if (error) throw new Error(`${action}: ${error.message}`);
}

export function supabaseReminderStore(db: SupabaseClient): ReminderStore {
  return {
    async pendingDue(before, after) {
      const { data, error } = await db.from("child_health_pending")
        .select("child_id,parent_id,delete_after,child:children(name)")
        .lte("delete_after", before).gt("delete_after", after);
      fail("child_health_pending", error);
      const rows = (data ?? []) as unknown as {
        child_id: string;
        parent_id: string;
        delete_after: string;
        child: { name: string | null } | null;
      }[];
      return rows.map((row): PendingChild => ({
        childId: row.child_id,
        parentId: row.parent_id,
        childName: row.child?.name ?? null,
        deleteAfter: row.delete_after,
      }));
    },

    async parent(parentId) {
      const { data, error } = await db.from("profiles").select("email,enabled,deleted_at")
        .eq("id", parentId).maybeSingle();
      fail("profiles", error);
      if (!data) return { email: null, active: false };
      return { email: data.email ?? null, active: data.enabled !== false && !data.deleted_at };
    },

    async claim(parentId): Promise<Claim | null> {
      const inserted = await db.from("child_health_reminder_log").upsert(
        { parent_id: parentId, status: "PENDING", attempts: 1 },
        { onConflict: "parent_id", ignoreDuplicates: true },
      ).select("parent_id");
      fail("child_health_reminder_log insert", inserted.error);
      if (inserted.data?.length) return { parentId };

      const { data: existing, error } = await db.from("child_health_reminder_log")
        .select("status,attempts,updated_at").eq("parent_id", parentId).maybeSingle();
      fail("child_health_reminder_log read", error);
      if (!existing || existing.attempts >= MAX_ATTEMPTS) return null;
      const stalePending = existing.status === "PENDING" &&
        Date.now() - Date.parse(existing.updated_at) > STALE_PENDING_MS;
      if (existing.status !== "FAILED" && !stalePending) return null;
      const retried = await db.from("child_health_reminder_log")
        .update({ status: "PENDING", attempts: existing.attempts + 1, error: null })
        .eq("parent_id", parentId).eq("status", existing.status).eq("attempts", existing.attempts)
        .select("parent_id");
      fail("child_health_reminder_log retry", retried.error);
      return retried.data?.length ? { parentId } : null;
    },

    async finish(claim, result) {
      const { error } = await db.from("child_health_reminder_log").update({
        status: result.status,
        provider_message_id: result.providerId ?? null,
        error: result.error ?? null,
        sent_at: result.status === "SENT" ? new Date().toISOString() : null,
      }).eq("parent_id", claim.parentId);
      fail("child_health_reminder_log finish", error);
    },
  };
}

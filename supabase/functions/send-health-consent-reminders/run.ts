import { recipientAllowed, type SubscriptionEmailsMode } from "../_shared/subscription-emails.ts";
import type { RenderedEmail } from "../_shared/subscription-email-templates.ts";
import { firstNameOf, renderHealthReminder } from "./template.ts";

export const REMINDER_LEAD_MS = 7 * 86_400_000;
export const MAX_ATTEMPTS = 3;

export interface PendingChild {
  childId: string;
  parentId: string;
  childName: string | null;
  deleteAfter: string;
}

export interface Parent {
  email: string | null;
  active: boolean;
}

export interface Claim {
  parentId: string;
}

export interface ReminderStore {
  pendingDue(before: string, after: string): Promise<PendingChild[]>;
  parent(parentId: string): Promise<Parent>;
  claim(parentId: string): Promise<Claim | null>;
  finish(
    claim: Claim,
    result: { status: "SENT" | "FAILED" | "SKIPPED"; providerId?: string; error?: string },
  ): Promise<void>;
}

export interface ReminderSender {
  send(to: string, email: RenderedEmail, idempotencyKey: string): Promise<{ id: string }>;
}

export interface ReminderOptions {
  store: ReminderStore;
  sender: ReminderSender | null;
  mode: SubscriptionEmailsMode;
  allowed: Set<string>;
  siteUrl: string;
  now: Date;
}

export interface ReminderSummary {
  mode: SubscriptionEmailsMode;
  parents: number;
  sent: number;
  skipped: number;
  failed: number;
}

export function groupByParent(rows: PendingChild[]): Map<string, PendingChild[]> {
  const groups = new Map<string, PendingChild[]>();
  for (const row of [...rows].sort((a, b) => a.childId.localeCompare(b.childId))) {
    groups.set(row.parentId, [...(groups.get(row.parentId) ?? []), row]);
  }
  return groups;
}

export async function runHealthReminders(options: ReminderOptions): Promise<ReminderSummary> {
  const { store, sender, mode, allowed, siteUrl, now } = options;
  const summary: ReminderSummary = { mode, parents: 0, sent: 0, skipped: 0, failed: 0 };
  if (mode === "off" || !sender) return summary;

  const rows = await store.pendingDue(new Date(now.getTime() + REMINDER_LEAD_MS).toISOString(), now.toISOString());
  for (const [parentId, children] of groupByParent(rows)) {
    summary.parents++;
    const parent = await store.parent(parentId);
    const reachable = parent.active && Boolean(parent.email);
    if (reachable && !recipientAllowed(mode, allowed, parent.email)) {
      summary.skipped++;
      continue;
    }
    const claim = await store.claim(parentId);
    if (!claim) continue;
    if (!reachable) {
      await store.finish(claim, { status: "SKIPPED", error: "no active recipient" });
      summary.skipped++;
      continue;
    }
    const email = renderHealthReminder({
      children: children.map((child) => ({ id: child.childId, firstName: firstNameOf(child.childName) })),
      deleteAfter: children.map((child) => child.deleteAfter).sort()[0],
      siteUrl,
    });
    try {
      const result = await sender.send(parent.email!, email, `health-consent-reminder:${parentId}`);
      await store.finish(claim, { status: "SENT", providerId: result.id });
      summary.sent++;
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      await store.finish(claim, { status: "FAILED", error: message.slice(0, 1000) });
      summary.failed++;
    }
  }
  return summary;
}

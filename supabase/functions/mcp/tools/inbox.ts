import { z } from "npm:zod@4.3.6";
import type { ToolContext } from "../context.ts";
import { defineTool } from "../lib/define.ts";
import { fromDb } from "../lib/errors.ts";
import { id } from "./shared.ts";

// These RPCs derive both recipient and audience from the authenticated profile.
const scope = "Doar pentru rolul activ al contului conectat, fără parametrul as.";

type Row = { id: string; kind: string; path: string; created_at: string; read_at: string | null };

async function mark(ctx: ToolContext, target: { p_id: string; p_all: false } | { p_id: null; p_all: true }) {
  const { error } = await ctx.db.rpc("mark_notifications_read", target);
  if (error) throw fromDb(error, "Nu am putut marca notificările ca citite.");
  // A void RPC does not reveal whether an individual notification exists.
  return { ok: true };
}

export const inboxTools = [
  defineTool({
    name: "list_notifications",
    title: "Notificările mele",
    description: `Listează notificările din ultimele 30 de zile, de la cele mai noi, fără să le marcheze ca citite. ${scope}`,
    input: z.strictObject({
      offset: z.number().int().min(0).max(2147483647).default(0),
      limit: z.number().int().min(1).max(100).default(30),
    }),
    kind: "read",
    requiresInboxAccess: true,
    roles: ["COACH", "CLUB"],
    run: async ({ offset, limit }, ctx) => {
      const { data, error } = await ctx.db.rpc("list_notifications", { p_offset: offset, p_limit: limit });
      if (error) throw fromDb(error, "Nu am putut încărca notificările.");
      return {
        notifications: (data as Row[]).map(({ id, kind, path, created_at, read_at }) => ({
          id, kind, path, createdAt: created_at, readAt: read_at,
        })),
      };
    },
  }),
  defineTool({
    name: "get_notification_unread_count",
    title: "Numărul notificărilor necitite",
    description: `Numără notificările necitite din ultimele 30 de zile. ${scope}`,
    input: z.strictObject({}),
    kind: "read",
    requiresInboxAccess: true,
    roles: ["COACH", "CLUB"],
    run: async (_, ctx) => {
      const { data, error } = await ctx.db.rpc("notification_unread_count");
      if (error) throw fromDb(error, "Nu am putut număra notificările.");
      return { unreadCount: data };
    },
  }),
  defineTool({
    name: "mark_notification_read",
    title: "Marchează o notificare ca citită",
    description: `Marchează notificarea indicată ca citită dacă există în lista ta. Marcarea poate opri alerta web dacă nu a fost trimisă încă. ${scope}`,
    input: z.strictObject({ notificationId: id("notificării din list_notifications") }),
    kind: "write",
    requiresInboxAccess: true,
    roles: ["COACH", "CLUB"],
    run: ({ notificationId }, ctx) => mark(ctx, { p_id: notificationId, p_all: false }),
  }),
  defineTool({
    name: "mark_all_notifications_read",
    title: "Marchează toate notificările ca citite",
    description: `Marchează ca citite toate notificările din ultimele 30 de zile, inclusiv cele din afara paginii curente. Marcarea poate opri alertele web care nu au fost trimise încă. Cere confirmarea înainte. ${scope}`,
    input: z.strictObject({}),
    kind: "destructive",
    requiresInboxAccess: true,
    roles: ["COACH", "CLUB"],
    run: (_, ctx) => mark(ctx, { p_id: null, p_all: true }),
  }),
];

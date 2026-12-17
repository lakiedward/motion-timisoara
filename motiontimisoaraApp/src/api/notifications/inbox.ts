import { supabase } from '@/lib/supabase'

export interface NotificationItem {
  id: string
  kind: string
  path: string
  createdAt: string
  readAt: string | null
}

export async function listNotifications(offset = 0, limit = 30): Promise<NotificationItem[]> {
  const { data, error } = await supabase.rpc('list_notifications', {
    p_offset: offset,
    p_limit: limit,
  })
  if (error) throw error
  return data.map(({ id, kind, path, created_at, read_at }) => ({
    id,
    kind,
    path,
    createdAt: created_at,
    readAt: read_at,
  }))
}

export async function getUnreadCount(): Promise<number> {
  const { data, error } = await supabase.rpc('notification_unread_count')
  if (error) throw error
  return data
}

async function mark(p_id: string | null, p_all: boolean): Promise<void> {
  const { error } = await supabase.rpc('mark_notifications_read', { p_id, p_all })
  if (error) throw error
}

export function markNotificationRead(id: string) {
  return mark(id, false)
}

export function markAllNotificationsRead() {
  return mark(null, true)
}

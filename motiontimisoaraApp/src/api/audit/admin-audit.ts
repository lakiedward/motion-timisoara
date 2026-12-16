import type { Json } from '@/lib/database.types'
import { supabase } from '@/lib/supabase'

export const ADMIN_AUDIT_QUERY_KEY = ['admin-audit-log'] as const
export const ADMIN_AUDIT_PAGE_SIZE = 25

export type AdminAuditRefund = {
  amount: number
  currency: string
  method: 'CARD' | 'CASH'
  kind: 'total' | 'partial' | 'failed'
}

export type AdminAuditEntry = {
  id: string
  createdAt: string
  actorId: string | null
  actorName: string | null
  action: string
  entityType: string
  entityId: string
  columns: string[]
  source: AdminAuditSource
  refund?: AdminAuditRefund
}

export type AdminAuditSource = 'admin' | 'owner'

export type AdminAuditCursor = { createdAt: string; id: string }

export type AdminAuditQuery = { before?: AdminAuditCursor | null; entityType?: string | null }

function refundFrom(details: Json | undefined): AdminAuditRefund | undefined {
  if (!details || typeof details !== 'object' || Array.isArray(details)) return undefined
  const { amount, currency, method, refund_kind: kind } = details
  if (typeof amount !== 'number' || !Number.isSafeInteger(amount)) return undefined
  return {
    amount,
    currency: typeof currency === 'string' ? currency : 'RON',
    method: method === 'CASH' ? 'CASH' : 'CARD',
    kind: kind === 'total' || kind === 'failed' ? kind : 'partial',
  }
}

export async function getAdminAuditLog(query: AdminAuditQuery = {}): Promise<AdminAuditEntry[]> {
  const { data, error } = await supabase.rpc('admin_audit_log', {
    p_before: query.before?.createdAt,
    p_before_id: query.before?.id,
    p_entity_type: query.entityType ?? undefined,
    p_limit: ADMIN_AUDIT_PAGE_SIZE,
  })
  if (error) throw new Error('Nu am putut încărca jurnalul.', { cause: error })
  return (data ?? []).map((row) => ({
    id: row.id,
    createdAt: row.created_at,
    actorId: row.actor_user_id ?? null,
    actorName: row.actor_name ?? null,
    action: row.action,
    entityType: row.entity_type,
    entityId: row.entity_id,
    columns: row.columns ?? [],
    source: row.source === 'owner' ? 'owner' : 'admin',
    refund: refundFrom(row.details),
  }))
}

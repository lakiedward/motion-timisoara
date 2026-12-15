import { beforeEach, expect, test, vi } from 'vitest'

import { ADMIN_AUDIT_PAGE_SIZE, getAdminAuditLog } from './admin-audit'

const rpc = vi.fn()
vi.mock('@/lib/supabase', () => ({ supabase: { rpc: (...args: unknown[]) => rpc(...args) } }))

beforeEach(() => rpc.mockReset())

test('reads the first page without a cursor or filter', async () => {
  rpc.mockResolvedValue({
    data: [
      {
        id: 'log-1',
        created_at: '2026-12-15T10:00:00Z',
        actor_user_id: 'admin-1',
        actor_name: 'Admin Unu',
        action: 'club.approve',
        entity_type: 'clubs',
        entity_id: 'club-1',
        columns: null,
      },
    ],
    error: null,
  })
  const rows = await getAdminAuditLog()
  expect(rpc).toHaveBeenCalledWith('admin_audit_log', {
    p_before: undefined,
    p_before_id: undefined,
    p_entity_type: undefined,
    p_limit: ADMIN_AUDIT_PAGE_SIZE,
  })
  expect(rows).toEqual([
    {
      id: 'log-1',
      createdAt: '2026-12-15T10:00:00Z',
      actorId: 'admin-1',
      actorName: 'Admin Unu',
      action: 'club.approve',
      entityType: 'clubs',
      entityId: 'club-1',
      columns: [],
    },
  ])
})

test('passes the keyset cursor and the entity filter', async () => {
  rpc.mockResolvedValue({ data: [], error: null })
  await getAdminAuditLog({
    before: { createdAt: '2026-12-15T10:00:00Z', id: 'log-1' },
    entityType: 'sports',
  })
  expect(rpc).toHaveBeenCalledWith('admin_audit_log', {
    p_before: '2026-12-15T10:00:00Z',
    p_before_id: 'log-1',
    p_entity_type: 'sports',
    p_limit: ADMIN_AUDIT_PAGE_SIZE,
  })
})

test('a server refusal becomes a Romanian error', async () => {
  rpc.mockResolvedValue({ data: null, error: { code: '42501', message: 'denied' } })
  await expect(getAdminAuditLog()).rejects.toThrow('Nu am putut încărca jurnalul.')
})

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
        source: 'admin',
      },
      {
        id: 'log-2',
        created_at: '2026-12-15T09:00:00Z',
        actor_user_id: 'owner-1',
        actor_name: 'Club Doi',
        action: 'club.resubmit',
        entity_type: 'clubs',
        entity_id: 'club-1',
        columns: [],
        source: 'owner',
      },
      {
        id: 'log-3',
        created_at: '2026-12-15T08:00:00Z',
        actor_user_id: 'admin-1',
        actor_name: 'Admin Unu',
        action: 'club.reject',
        entity_type: 'clubs',
        entity_id: 'club-1',
        columns: [],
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
      source: 'admin',
    },
    {
      id: 'log-2',
      createdAt: '2026-12-15T09:00:00Z',
      actorId: 'owner-1',
      actorName: 'Club Doi',
      action: 'club.resubmit',
      entityType: 'clubs',
      entityId: 'club-1',
      columns: [],
      source: 'owner',
    },
    {
      id: 'log-3',
      createdAt: '2026-12-15T08:00:00Z',
      actorId: 'admin-1',
      actorName: 'Admin Unu',
      action: 'club.reject',
      entityType: 'clubs',
      entityId: 'club-1',
      columns: [],
      source: 'admin',
    },
  ])
})

test('reads the amount and kind of a refund', async () => {
  rpc.mockResolvedValue({
    data: [
      {
        id: 'log-9',
        created_at: '2026-12-16T10:00:00Z',
        actor_user_id: 'admin-1',
        actor_name: 'Admin Unu',
        action: 'payment.refund',
        entity_type: 'payments',
        entity_id: 'pay-1',
        columns: [],
        source: 'admin',
        details: { amount: 20000, currency: 'RON', method: 'CASH', refund_kind: 'partial' },
      },
      {
        id: 'log-10',
        created_at: '2026-12-16T09:00:00Z',
        actor_user_id: 'admin-1',
        actor_name: 'Admin Unu',
        action: 'club.approve',
        entity_type: 'clubs',
        entity_id: 'club-1',
        columns: [],
        source: 'admin',
        details: null,
      },
    ],
    error: null,
  })
  const [refund, other] = await getAdminAuditLog()
  expect(refund.refund).toEqual({ amount: 20000, currency: 'RON', method: 'CASH', kind: 'partial' })
  expect(other.refund).toBeUndefined()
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

test.each(['payment.deposit', 'payment.balance'])(
  'keeps %s distinct from refunds',
  async (action) => {
    const details = { amount: 12550, currency: 'RON', method: 'CASH' }
    rpc.mockResolvedValue({
      data: [details, { ...details, amount: -1 }, null].map((value) => ({
        action,
        entity_type: 'payments',
        details: value,
      })),
      error: null,
    })
    const [valid, invalid, missing] = await getAdminAuditLog()
    expect(valid.installment).toEqual(details)
    expect(valid.refund).toBeUndefined()
    expect(invalid.installment).toBeUndefined()
    expect(missing.installment).toBeUndefined()
  },
)

test('reads who withdrew from a camp and ignores incomplete details', async () => {
  const row = {
    id: 'log-1',
    created_at: '2026-12-19T10:00:00Z',
    action: 'enrollment.cancel',
    entity_type: 'enrollments',
    entity_id: 'e1',
    source: 'admin',
  }
  rpc.mockResolvedValue({
    data: [
      { ...row, details: { withdrawn_by: 'ORGANIZER', owed: 3000, undecided: 0, currency: 'RON' } },
      { ...row, details: { withdrawn_by: 'ORGANIZER' } },
      { ...row, action: 'enrollment.retain', details: { amount: 2000, currency: 'RON' } },
      { ...row, action: 'enrollment.retain', details: {} },
    ],
    error: null,
  })
  const rows = await getAdminAuditLog()
  expect(rows[0].cancellation).toEqual({
    withdrawnBy: 'ORGANIZER',
    owed: 3000,
    undecided: 0,
    currency: 'RON',
  })
  expect(rows[1].cancellation).toBeUndefined()
  expect(rows[2].retained).toEqual({ amount: 2000, currency: 'RON' })
  expect(rows[3].retained).toBeUndefined()
})

import { expect, test, vi } from 'vitest'

import { getRefundsDue } from './refund-due'

const { from, not, neq, order } = vi.hoisted(() => {
  const order = vi.fn()
  const neq = vi.fn(() => ({ order }))
  const not = vi.fn(() => ({ neq }))
  return { order, neq, not, from: vi.fn(() => ({ select: () => ({ not }) })) }
})
vi.mock('@/lib/supabase', () => ({ supabase: { from } }))

test('cere doar plățile marcate pentru rambursare și încă nerambursate', async () => {
  order.mockResolvedValueOnce({
    data: [{ id: 'p1', paid_at: '2026-11-04T08:42:00Z', created_at: '2026-11-01T08:00:00Z' }],
    error: null,
  })
  await expect(getRefundsDue()).resolves.toEqual([{ id: 'p1', paidAt: '2026-11-04T08:42:00Z' }])
  expect(from).toHaveBeenCalledWith('payments')
  expect(not).toHaveBeenCalledWith('refund_required_at', 'is', null)
  expect(neq).toHaveBeenCalledWith('status', 'REFUNDED')
})

test('nu ascunde o eroare de citire', async () => {
  order.mockResolvedValueOnce({ data: null, error: { message: 'down' } })
  await expect(getRefundsDue()).rejects.toThrow('Nu am putut verifica plățile de rambursat.')
})

import { expect, test, vi } from 'vitest'

import { getRefundsDue } from './refund-due'

const rpc = vi.hoisted(() => vi.fn())
vi.mock('@/lib/supabase', () => ({ supabase: { rpc } }))

test('marchează plățile primite și tolerează un istoric lipsă', async () => {
  rpc.mockResolvedValueOnce({ data: [{ id: 'p1', amount: 5000, refunds: null }], error: null })
  await expect(getRefundsDue()).resolves.toEqual([
    { id: 'p1', amount: 5000, refunds: [], refund_due: true },
  ])
  expect(rpc).toHaveBeenCalledWith('get_admin_refunds_due')
})

test('nu ascunde o eroare de citire', async () => {
  rpc.mockResolvedValueOnce({ data: null, error: { message: 'down' } })
  await expect(getRefundsDue()).rejects.toThrow('Nu am putut verifica plățile de rambursat.')
})

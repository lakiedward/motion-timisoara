import { afterEach, beforeEach, expect, test, vi } from 'vitest'

import { OFFLINE_ERROR } from '@/lib/connection'
import { supabase } from '@/lib/supabase'
import { cancelCampEnrollment, confirmCampRefund } from './camp-cancellations'

vi.mock('@/lib/supabase', () => ({ supabase: { rpc: vi.fn() } }))

const rpc = vi.mocked(supabase.rpc)
const lost = { data: null, error: { code: '', message: 'Failed to fetch' } } as never

beforeEach(() => void rpc.mockReset())
afterEach(() => void vi.restoreAllMocks())

const confirmedRefund = (id: string) =>
  ({
    data: [
      {
        history: [
          {
            event: 'refund_confirmed',
            at: '2026-12-19T10:00:00Z',
            role: 'ORGANIZER',
            refund_id: id,
            amount: 30000,
            status: 'succeeded',
          },
        ],
        deposit_terms: null,
      },
    ],
    error: null,
  }) as never

test('without internet neither action sends a request, now or after reconnecting', async () => {
  const connection = vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false)
  await expect(cancelCampEnrollment({ enrollmentId: 'e1' })).rejects.toThrow(OFFLINE_ERROR)
  await expect(confirmCampRefund('r1')).rejects.toThrow(OFFLINE_ERROR)
  connection.mockReturnValue(true)
  window.dispatchEvent(new Event('online'))
  await Promise.resolve()
  expect(rpc).not.toHaveBeenCalled()
})

test('a refund confirmed on the server is recognized when its answer is lost', async () => {
  rpc.mockResolvedValueOnce(lost).mockResolvedValueOnce(confirmedRefund('r1'))
  await expect(confirmCampRefund('r1')).resolves.toBe(false)
})

test.each([
  ['another refund was confirmed', confirmedRefund('r2')],
  ['the list cannot be read', lost],
])('a lost answer stays an error when %s', async (_, list) => {
  rpc.mockResolvedValueOnce(lost).mockResolvedValueOnce(list)
  await expect(confirmCampRefund('r1')).rejects.toThrow('Nu am putut confirma restituirea.')
})

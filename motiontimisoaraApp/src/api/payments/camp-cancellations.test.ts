import { afterEach, beforeEach, expect, test, vi } from 'vitest'

import { OFFLINE_ERROR } from '@/lib/connection'
import { supabase } from '@/lib/supabase'
import {
  cancelCampEnrollment,
  confirmCampRefund,
  UnconfirmedActionError,
} from './camp-cancellations'

vi.mock('@/lib/supabase', () => ({ supabase: { rpc: vi.fn() } }))

const rpc = vi.mocked(supabase.rpc)
const answer = (error: object) => ({ data: null, error }) as never
const lost = answer({ code: '', message: 'Failed to fetch' })
const gateway = answer({ message: '<html>502 Bad Gateway</html>' })
const refused = answer({ code: '22023', message: 'Înscrierea nu se mai poate anula.' })
const CHECK_FIRST = 'Reîncarcă pagina și verifică înainte să încerci din nou.'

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

test('a refund read back as not confirmed is a plain failure', async () => {
  rpc.mockResolvedValueOnce(lost).mockResolvedValueOnce(confirmedRefund('r2'))
  await expect(confirmCampRefund('r1')).rejects.toThrow('Nu am putut confirma restituirea.')
})

test.each([
  ['a lost connection', lost],
  ['a gateway error', gateway],
])('%s never says that the action failed', async (_, result) => {
  rpc.mockResolvedValue(result)
  const cancellation = cancelCampEnrollment({ enrollmentId: 'e1' })
  await expect(cancellation).rejects.toBeInstanceOf(UnconfirmedActionError)
  await expect(cancellation).rejects.toThrow(
    `Nu am putut verifica dacă înscrierea a fost anulată. ${CHECK_FIRST}`,
  )
  await expect(confirmCampRefund('r1')).rejects.toThrow(
    `Nu am putut verifica dacă restituirea a fost confirmată. ${CHECK_FIRST}`,
  )
})

test('a clear refusal keeps the message of the server', async () => {
  rpc.mockResolvedValue(refused)
  await expect(cancelCampEnrollment({ enrollmentId: 'e1' })).rejects.toThrow(
    'Înscrierea nu se mai poate anula.',
  )
  await expect(confirmCampRefund('r1')).rejects.toThrow('Înscrierea nu se mai poate anula.')
})

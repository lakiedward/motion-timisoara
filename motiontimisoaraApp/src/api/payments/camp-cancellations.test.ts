import { beforeEach, expect, test, vi } from 'vitest'

import { cancelCampEnrollment, confirmCampRefund, getCampCancellations } from './camp-cancellations'

const rpc = vi.fn()
vi.mock('@/lib/supabase', () => ({ supabase: { rpc: (...args: unknown[]) => rpc(...args) } }))

beforeEach(() => rpc.mockReset())

const row = {
  enrollment_id: 'e1',
  payment_id: 'p1',
  camp_id: 'c1',
  camp_title: 'Tabără',
  participant_name: 'Matei',
  cancelled_by: null,
  reason: null,
  cancelled_at: null,
  organizer_cancelled_at: null,
  currency: 'RON',
  collected_amount: 3000,
  returned_amount: 0,
  owed_refund_id: null,
  owed_amount: 0,
  undecided_amount: 3000,
  deposit_terms: null,
  history: [],
}

test('reads cancellations, accepted terms and only known history entries', async () => {
  rpc.mockResolvedValue({
    data: [
      row,
      {
        ...row,
        cancelled_by: 'PARTICIPANT',
        deposit_terms: {
          depositDue: 'Azi',
          cancellation: 'Până la început',
          refund: 'Se reține 20%',
        },
        history: [
          { event: 'cancelled', at: '2026-12-19T10:00:00Z', role: 'PARTICIPANT', name: 'Ana' },
          { event: 'future_event', at: '2026-12-19T10:00:00Z' },
          null,
        ],
      },
    ],
    error: null,
  })
  const [unknown, participant] = await getCampCancellations()
  expect(unknown).toMatchObject({ cancelledBy: null, cancelledAt: null, terms: [], history: [] })
  expect(participant.terms).toEqual(['Până la început', 'Se reține 20%'])
  expect(participant.history).toEqual([
    {
      event: 'cancelled',
      at: '2026-12-19T10:00:00Z',
      role: 'PARTICIPANT',
      name: 'Ana',
      reason: null,
      refundId: null,
      amount: null,
      status: null,
    },
  ])
})

test('sends who withdrew and shows only the readable server errors', async () => {
  rpc.mockResolvedValueOnce({ data: { changed: true, owed: 3000, undecided: 0 }, error: null })
  await expect(
    cancelCampEnrollment({ enrollmentId: 'e1', reason: 'Vreme rea', withdrawnBy: 'ORGANIZER' }),
  ).resolves.toEqual({ changed: true, owed: 3000, undecided: 0 })
  expect(rpc).toHaveBeenCalledWith('cancel_camp_enrollment', {
    p_enrollment_id: 'e1',
    p_reason: 'Vreme rea',
    p_withdrawn_by: 'ORGANIZER',
  })
  rpc.mockResolvedValueOnce({ data: null, error: { code: '22023', message: 'Scrie motivul.' } })
  await expect(cancelCampEnrollment({ enrollmentId: 'e1' })).rejects.toThrow('Scrie motivul.')
  rpc.mockResolvedValueOnce({ data: null, error: { code: 'XX000', message: 'internal detail' } })
  await expect(cancelCampEnrollment({ enrollmentId: 'e1' })).rejects.toThrow(
    'Nu am putut anula înscrierea.',
  )
})

test('reports whether the confirmation changed anything', async () => {
  rpc.mockResolvedValueOnce({ data: true, error: null })
  await expect(confirmCampRefund('r1')).resolves.toBe(true)
  rpc.mockResolvedValueOnce({ data: false, error: null })
  await expect(confirmCampRefund('r1')).resolves.toBe(false)
  expect(rpc).toHaveBeenCalledWith('confirm_camp_refund', { p_refund_id: 'r1' })
})

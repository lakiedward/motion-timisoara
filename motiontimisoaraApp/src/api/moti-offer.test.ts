import { beforeEach, expect, test, vi } from 'vitest'

import { askMotiOffer, parseOfferReply } from './moti-offer'

const invoke = vi.hoisted(() => vi.fn())
vi.mock('@/lib/supabase', () => ({ supabase: { functions: { invoke } } }))

const failed = { status: 'unavailable', reason: 'failed' }

beforeEach(() => {
  invoke.mockReset()
  vi.stubEnv('VITE_MOTI_OFFER', '1')
})

test('with the switch off nothing is sent', async () => {
  vi.stubEnv('VITE_MOTI_OFFER', '0')
  expect(await askMotiOffer('curs de înot')).toEqual({ status: 'unavailable', reason: 'off' })
  expect(invoke).not.toHaveBeenCalled()
})

test('sends only the message, the draft and the club view, to the offer function alone', async () => {
  invoke.mockResolvedValue({ data: { status: 'cancelled' }, error: null })
  await askMotiOffer('joi', { kind: 'course', name: 'Înot' }, 'club')
  await askMotiOffer('curs')
  expect(invoke.mock.calls).toEqual([
    [
      'moti-offer',
      {
        body: { message: 'joi', draft: { kind: 'course', name: 'Înot' }, as: 'club' },
        timeout: 12_000,
      },
    ],
    ['moti-offer', { body: { message: 'curs' }, timeout: 12_000 }],
  ])
})

test.each([
  ['an HTTP error', () => invoke.mockResolvedValue({ data: null, error: new Error('403') })],
  ['a network failure', () => invoke.mockRejectedValue(new Error('rețea'))],
])('%s fails once, without a second call', async (_name, arrange) => {
  arrange()
  expect(await askMotiOffer('curs')).toEqual(failed)
  expect(invoke).toHaveBeenCalledTimes(1)
})

test('keeps only the agreed fields of a proposal', () => {
  expect(
    parseOfferReply({
      status: 'proposal',
      draft: { kind: 'course', name: ' Înot ', weekday: 4, price: 50, capacity: 12 },
      note: 'Prețul se completează în formular.',
    }),
  ).toEqual({
    status: 'proposal',
    draft: { kind: 'course', name: 'Înot', weekday: 4 },
    note: 'Prețul se completează în formular.',
  })
})

test.each([
  null,
  'text',
  {},
  { status: 'saved' },
  { status: 'proposal' },
  { status: 'proposal', draft: { kind: 'competition' } },
  { status: 'proposal', draft: { kind: 'course', weekday: 8 } },
  { status: 'proposal', draft: { kind: 'course', name: 5 } },
  { status: 'proposal', draft: { kind: 'course', name: 'a'.repeat(121) } },
  { status: 'clarify', reply: 7 },
  { status: 'unavailable', reason: 'alt' },
])('an answer outside the contract is a failure: %j', (data) => {
  expect(parseOfferReply(data)).toEqual(failed)
})

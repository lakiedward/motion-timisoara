import { beforeEach, expect, test, vi } from 'vitest'

import { askMotiOffer, askMotiOfferChat, parseChatOfferReply, parseOfferReply } from './moti-offer'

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

test('chat mode sends mode, phase, hasPhoto, draft and club view to moti-offer', async () => {
  invoke.mockResolvedValue({ data: { status: 'confirm', action: 'publish' }, error: null })
  const res = await askMotiOfferChat({
    message: 'Creează și publică',
    phase: 'ready_camp',
    draft: { kind: 'camp', name: 'Delfinii', price: 500, adultPrice: 0 },
    hasPhoto: true,
    as: 'club',
  })
  expect(res).toEqual({ status: 'confirm', action: 'publish' })
  expect(invoke).toHaveBeenCalledWith('moti-offer', {
    body: {
      mode: 'chat',
      message: 'Creează și publică',
      phase: 'ready_camp',
      draft: { kind: 'camp', name: 'Delfinii', price: 500, adultPrice: 0 },
      hasPhoto: true,
      as: 'club',
    },
    timeout: 12_000,
  })
})

test('chat mode parses all 17 offer fields and strips unknown keys', () => {
  expect(
    parseChatOfferReply({
      status: 'proposal',
      draft: {
        kind: 'camp',
        name: ' Delfinii ',
        description: 'Tabără de vară',
        sport: 'Înot',
        coach: 'Alex Test',
        location: 'Sala Mare',
        capacity: 20,
        price: 500.5,
        adultPrice: 0,
        ageFrom: 7,
        ageTo: 14,
        startDate: '2030-08-10',
        endDate: '2030-08-15',
        weekday: 4,
        startTime: '17:00',
        endTime: '18:30',
        rules: 'Fără telefoane.',
        hero: 'bad',
        id: 'ignored',
      },
      note: 'Am actualizat.',
    }),
  ).toEqual({
    status: 'proposal',
    draft: {
      kind: 'camp',
      name: 'Delfinii',
      description: 'Tabără de vară',
      sport: 'Înot',
      coach: 'Alex Test',
      location: 'Sala Mare',
      capacity: 20,
      price: 500.5,
      adultPrice: 0,
      ageFrom: 7,
      ageTo: 14,
      startDate: '2030-08-10',
      endDate: '2030-08-15',
      weekday: 4,
      startTime: '17:00',
      endTime: '18:30',
      rules: 'Fără telefoane.',
    },
    note: 'Am actualizat.',
  })
})

test('chat mode accepts help, cancelled, confirm, and rejects invalid replies', () => {
  expect(parseChatOfferReply({ status: 'help', draft: { kind: 'course' } })).toEqual({
    status: 'help',
    draft: { kind: 'course' },
  })
  expect(parseChatOfferReply({ status: 'cancelled' })).toEqual({ status: 'cancelled' })
  expect(parseChatOfferReply({ status: 'confirm', action: 'create' })).toEqual({
    status: 'confirm',
    action: 'create',
  })
  for (const invalid of [
    { status: 'confirm' },
    { status: 'confirm', action: 'save' },
    { status: 'proposal', draft: {} },
    { status: 'proposal', draft: { price: -5 } },
    { status: 'proposal', draft: { price: 12.345 } },
    { status: 'proposal', draft: { capacity: 12.5 } },
    { status: 'proposal', draft: { ageFrom: 14, ageTo: 7 } },
    { status: 'proposal', draft: { startDate: '2030-02-31' } },
    { status: 'proposal', draft: { startTime: '18:00', endTime: '17:00' } },
    { status: 'proposal', draft: { rules: 'a'.repeat(8001) } },
    { status: 'saved' },
  ]) {
    expect(parseChatOfferReply(invalid)).toEqual(failed)
  }
})

test('chat mode switch off sends nothing', async () => {
  vi.stubEnv('VITE_MOTI_OFFER', '0')
  expect(await askMotiOfferChat({ message: 'curs', phase: 'collecting' })).toEqual({
    status: 'unavailable',
    reason: 'off',
  })
  expect(invoke).not.toHaveBeenCalled()
})

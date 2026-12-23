import { act, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { useOfferChat } from './useOfferChat'
import { askMotiOfferChat, type ChatOfferReply } from '@/api/moti-offer'
import { MotiSaveError, saveMotiOffer } from '@/api/moti-save'
vi.mock('@/api/moti-save', () => ({
  saveMotiOffer: vi.fn(),
  MotiSaveError: class extends Error {
    uncertain = false
  },
}))
vi.mock('@/api/moti-offer', async () => {
  const actual = await vi.importActual<typeof import('@/api/moti-offer')>('@/api/moti-offer')
  return { ...actual, askMotiOfferChat: vi.fn() }
})
const save = vi.mocked(saveMotiOffer)
const remoteOffer = vi.mocked(askMotiOfferChat)
const request =
  'Creează un curs de înot „Delfinii”, la Sala Mare, joi 17:00-18:00, 12 locuri, 50 lei, descriere: Lecții în apă'
function start(role: 'COACH' | 'CLUB' = 'COACH') {
  const hook = renderHook(
    (key: string) => useOfferChat(key, { role, platform: 'web', screen: 'dashboard' }),
    { initialProps: 'fake:' + role },
  )
  const send = (s: string) =>
    act(async () => {
      await hook.result.current.send(s)
    })
  return { ...hook, send }
}
beforeEach(() => {
  save.mockReset()
  save.mockResolvedValue({ id: '123', path: '/coach/courses/123' })
  remoteOffer.mockReset()
  remoteOffer.mockResolvedValue({ status: 'unavailable', reason: 'off' })
})
afterEach(() => {
  vi.unstubAllEnvs()
})
it('keeps help local and never saves on incomplete, negated or stale instructions', async () => {
  const { result, send } = start()
  await send('Cum creez un curs?')
  expect(result.current.turns.at(-1)?.answer).toBeDefined()
  await send('Creează')
  await send('Creează un curs')
  await send('creează-l')
  expect(result.current.canConfirm).toBe(false)
  await send(request)
  expect(result.current.canConfirm).toBe(true)
  const old = result.current.confirm
  await send('25 locuri')
  act(() => old())
  expect(save).not.toHaveBeenCalled()
  expect(result.current.turns.at(-1)?.text).toContain('25 locuri')
  await send('nu crea')
  expect(result.current.turns.at(-1)?.text).toBe(
    'Nu am creat oferta; detaliile au rămas pregătite. Scrie ce vrei să modifici, confirmă din nou sau scrie „Anulează” ca să o oprești.',
  )
  expect(result.current.canConfirm).toBe(false)
  await send('creează')
  expect(save).not.toHaveBeenCalled()
  expect(result.current.turns.at(-1)?.text).toContain('Oferta este încă pregătită.')
  expect(result.current.canConfirm).toBe(true)
  await send('Anulează')
  expect(result.current.turns.at(-1)?.text).toBe('Am oprit pregătirea ofertei.')
})
it('blocks repeat within one tick, clears after success and changes identity', async () => {
  const { result, send, rerender } = start()
  await send(request)
  await act(async () => {
    result.current.confirm()
    result.current.confirm()
  })
  await send('creează-l')
  expect(save).toHaveBeenCalledTimes(1)
  expect(result.current.turns.at(-2)?.path).toBe('/coach/courses/123')
  rerender('other:COACH')
  expect(result.current.turns).toEqual([])
})
it('drops an uncertain operation on tab teardown and requires a fresh review after reopening', async () => {
  const first = start()
  save.mockRejectedValueOnce(new Error('timeout'))
  await first.send(request)
  await first.send('creează-l')
  expect(first.result.current.uncertain).toBe(true)
  expect(first.result.current.turns.at(-1)?.text).toContain('verifică lista ofertelor')
  const original = save.mock.calls[0][1]
  first.unmount()
  const next = start()
  expect(next.result.current.turns).toEqual([])
  expect(next.result.current.canConfirm).toBe(false)
  expect(next.result.current.photo).toBeUndefined()
  await next.send('creează-l')
  expect(save).toHaveBeenCalledTimes(1)
  await next.send(request)
  await next.send('creează-l')
  expect(save).toHaveBeenCalledTimes(2)
  expect(save.mock.calls[1][1]).not.toBe(original)
})
it('retries only the exact uncertain operation', async () => {
  const { result, send } = start()
  save.mockRejectedValueOnce(new Error('timeout'))
  await send(request)
  await send('creează-l')
  expect(result.current.uncertain).toBe(true)
  expect(result.current.turns.at(-1)?.text).toContain('24 de ore')
  await send('25 locuri')
  act(() => result.current.cancel())
  await act(async () => result.current.confirm())
  expect(save.mock.calls[0]).toEqual(save.mock.calls[1])
  expect(result.current.uncertain).toBe(false)
})
it('does not echo contacts or save stale data after rejected corrections', async () => {
  const { result, send } = start()
  await send(request)
  await send('0722123456')
  await send('creează')
  expect(JSON.stringify(result.current.turns)).not.toContain('0722123456')
  expect(save).not.toHaveBeenCalled()
})

it('requires a new summary after refusal', async () => {
  const { result, send } = start()
  save.mockRejectedValueOnce(
    Object.setPrototypeOf(
      Object.assign(new Error('Refuzat'), { uncertain: false }),
      MotiSaveError.prototype,
    ),
  )
  await send(request)
  await send('creează')
  expect(result.current.turns.at(-1)?.text).toBe('Refuzat')
  await send('creează')
  expect(save).toHaveBeenCalledTimes(1)
  await send('15 locuri')
  expect(result.current.canConfirm).toBe(true)
})
it('discards a late response from another account', async () => {
  const { result, send, rerender } = start()
  let resolve!: (response: { id: string; path: string }) => void
  save.mockReturnValueOnce(
    new Promise((r) => {
      resolve = r
    }),
  )
  await send(request)
  act(() => result.current.confirm())
  rerender('other:COACH')
  await act(async () => resolve({ id: '123', path: '/coach/courses/123' }))
  expect(result.current.turns).toEqual([])
})
it('shows publication again after help and requires explicit camp publication', async () => {
  const { result, send } = start()
  await send(
    'Creează o tabără „Delfinii”, la Sala Mare, 10.08.2030 - 15.08.2030, 20 locuri, 500 lei',
  )
  act(() => result.current.attach(new File(['x'], 'x.png', { type: 'image/png' })))
  await send('Cum creez un curs?')
  expect(result.current.turns.at(-1)?.text).toContain('publică imediat')
  await send('Creeaz-o')
  await send('Creează')
  expect(save).not.toHaveBeenCalled()
  await send('Creează și publică')
  expect(save).toHaveBeenCalledOnce()
})
it.each([
  '1 200 lei',
  'Preț: 29, 90 lei',
  '29 .90 RON',
  'Preț 29 , 90',
  '29, 90 lei',
  'Preț:1 200 lei',
  'preț 1 200 lei',
  '12,5 locuri',
  'locuri: 12.5',
  '12,5 de locuri',
  '1 200 locuri',
  '500 lei copii, adulți gratis',
])('does not save ambiguous %s', async (value) => {
  const { send, result } = start()
  await send(request)
  expect(result.current.canConfirm).toBe(true)
  await send(value)
  expect(result.current.canConfirm).toBe(false)
  await send('Creează')
  expect(save).not.toHaveBeenCalled()
  await send('1200 lei')
  await send('Creează')
  expect(save.mock.calls[0][0]).toMatchObject({ capacity: 12, price: 1200 })
})
it.each(['COACH', 'CLUB'] as const)(
  'blocks publication until the price is clarified for %s',
  async (role) => {
    const { send, result } = start(role)
    await send(
      'Creează o tabără „Delfinii”, la Sala Mare, 10.08.2030 - 15.08.2030, 20 locuri, 500 lei',
    )
    act(() => result.current.attach(new File(['x'], 'x.png', { type: 'image/png' })))
    expect(result.current.canConfirm).toBe(true)
    await send('Preț: 29, 90 lei')
    expect(result.current.canConfirm).toBe(false)
    expect(result.current.turns.at(-1)?.text).toContain('29,90 lei')
    await send('Creează și publică')
    expect(save).not.toHaveBeenCalled()
    await send('Preț: 29,90 lei')
    await send('Creează și publică')
    expect(save).toHaveBeenCalledOnce()
    expect(save.mock.calls[0][0].price).toBe(29.9)
  },
)
it('sends independent camp rates and intact rules', async () => {
  const { send, result } = start()
  await send(
    'Creează o tabără „Delfinii”, la Sala Mare, 10.08.2030 - 15.08.2030, 20 locuri, 500 lei',
  )
  act(() => result.current.attach(new File(['x'], 'x.png', { type: 'image/png' })))
  const rules = 'Intrarea e gratis; amenda este 50 lei.\nSunt 15 locuri.'
  await send('Regulamentul este ' + rules)
  await send('Adulți gratis')
  expect(result.current.turns.at(-1)?.text).toContain('copii 500 lei')
  await send('Creează și publică')
  expect(save.mock.calls[0][0]).toMatchObject({ rules, price: 500, adultPrice: 0, capacity: 20 })
})
it('keeps multiline description separate from numeric fields', async () => {
  const { send } = start()
  const description = 'Înot; echipament 200 lei\nTransport gratis, 2 locuri.'
  await send(request.split('descriere:')[0] + 'descriere: ' + description)
  await send('Creează')
  expect(save.mock.calls[0][0]).toMatchObject({ description, capacity: 12, price: 50 })
})
it.each(['da, creează-l', 'hai, fă-l', 'salvează', 'salvează-l'])(
  'accepts natural draft confirmation %s',
  async (phrase) => {
    const { send } = start()
    await send(request)
    await send(phrase)
    expect(save).toHaveBeenCalledOnce()
  },
)
it.each(['publică', 'Creează și publică', 'ok', 'da', 'da, dar schimbă prețul', 'creează?'])(
  'does not save draft on ambiguous or mismatched %s',
  async (phrase) => {
    const { send, result } = start()
    await send(request)
    await send(phrase)
    expect(save).not.toHaveBeenCalled()
    expect(result.current.turns.at(-1)?.text).toBeTruthy()
  },
)
it('rejects draft publication with explicit explanation and accepts explicit camp publication', async () => {
  const draft = start()
  await draft.send(request)
  await draft.send('publică')
  expect(save).not.toHaveBeenCalled()
  expect(draft.result.current.turns.at(-1)?.text).toContain('ciornă inactivă')
  expect(draft.result.current.canConfirm).toBe(true)
  await draft.send('Creează')
  expect(save).toHaveBeenCalledOnce()

  save.mockClear()
  const camp = start()
  await camp.send(
    'Creează o tabără „Delfinii”, la Sala Mare, 10.08.2030 - 15.08.2030, 20 locuri, 500 lei',
  )
  act(() => camp.result.current.attach(new File(['x'], 'x.png', { type: 'image/png' })))
  for (const word of ['ok', 'da', 'bine', 'salvează', 'creează', 'creează?']) {
    await camp.send(word)
    expect(save).not.toHaveBeenCalled()
    expect(camp.result.current.canConfirm).toBe(true)
  }
  await camp.send('Publică tabăra')
  expect(save).toHaveBeenCalledOnce()
})
it.each(['renunț', 'nu mai vreau', 'lasă așa'])(
  'cancels naturally on %s and blocks subsequent confirmation',
  async (phrase) => {
    const { send, result } = start()
    await send(request)
    await send(phrase)
    expect(result.current.turns.at(-1)?.text).toBe('Am oprit pregătirea ofertei.')
    await send('Creează')
    expect(save).not.toHaveBeenCalled()
  },
)
it.each([
  'descriere: Andrei are autism',
  'curs numit Delfinii Maria Popescu are HIV',
])('blocks medical regression %s before remote call', async (text) => {
  vi.stubEnv('VITE_MOTI_OFFER', '1')
  const { send, result } = start()
  await send(text)
  expect(result.current.turns.at(-1)?.message).toBe('Mesaj oprit')
  expect(JSON.stringify(result.current.turns)).not.toContain('autism')
  expect(JSON.stringify(result.current.turns)).not.toContain('HIV')
  expect(remoteOffer).not.toHaveBeenCalled()
  expect(save).not.toHaveBeenCalled()
})
it('integrates GPT-6 Luna proposal, confirm, stopped, help, cancel and fallback cleanly', async () => {
  vi.stubEnv('VITE_MOTI_OFFER', '1')
  const { send, result, rerender } = start()
  const hero = new File(['x'], 'camp.png', { type: 'image/png' })
  const proposal: ChatOfferReply = {
    status: 'proposal',
    draft: {
      kind: 'camp',
      name: 'Delfinii',
      location: 'Sala Mare',
      startDate: '2030-08-10',
      endDate: '2030-08-15',
      capacity: 20,
      price: 29.9,
    },
  }
  remoteOffer.mockResolvedValueOnce(proposal)
  await send('aș vrea o tabără faină')
  expect(remoteOffer).toHaveBeenCalledWith(
    expect.objectContaining({ phase: 'collecting', message: 'aș vrea o tabără faină' }),
  )
  expect(result.current.turns.at(-1)?.text).toContain('Adaugă poza de copertă')
  expect(result.current.wantsPhoto).toBe(true)
  act(() => result.current.attach(hero))
  expect(result.current.turns.at(-1)?.text).toContain('29,90 lei')
  remoteOffer.mockResolvedValueOnce({ status: 'confirm', action: 'create' })
  await send('cred că e pregătită')
  expect(save).not.toHaveBeenCalled()
  expect(result.current.turns.at(-1)?.text).toContain('publică imediat')
  remoteOffer.mockResolvedValueOnce({ status: 'stopped' })
  await send('tabără cu ceva ascuns')
  expect(result.current.turns.at(-1)?.message).toBe('Mesaj oprit')
  expect(JSON.stringify(result.current.turns)).not.toContain('ceva ascuns')
  expect(result.current.canConfirm).toBe(false)
  remoteOffer.mockResolvedValueOnce({ status: 'proposal', draft: proposal.draft })
  await send('tabăra Delfinii')
  expect(result.current.photo).toBe(hero)
  expect(result.current.canConfirm).toBe(true)
  remoteOffer.mockResolvedValueOnce({ status: 'help' })
  await send('găsesc greu ofertele')
  expect(result.current.turns.at(-1)?.answer).toBeDefined()
  remoteOffer.mockResolvedValueOnce({ status: 'cancelled' })
  await send('lasă pe altă dată')
  expect(result.current.turns.at(-1)?.text).toBe('Am oprit pregătirea ofertei.')
  expect(remoteOffer).toHaveBeenCalledTimes(6)

  let finishLate!: (reply: ChatOfferReply) => void
  remoteOffer.mockReturnValueOnce(
    new Promise((resolve) => {
      finishLate = resolve
    }),
  )
  act(() => {
    void result.current.send('curs tardiv')
  })
  rerender('other:COACH')
  await act(async () => finishLate({ status: 'proposal', draft: { kind: 'course', name: 'X' } }))
  expect(result.current.turns).toEqual([])
})
it('falls back to local parsing when moti-offer returns unavailable', async () => {
  vi.stubEnv('VITE_MOTI_OFFER', '1')
  remoteOffer.mockResolvedValue({ status: 'unavailable', reason: 'failed' })
  const { send, result } = start()
  await send(request)
  expect(remoteOffer).toHaveBeenCalledOnce()
  expect(result.current.canConfirm).toBe(true)
  expect(result.current.turns.at(-1)?.text).toContain('Ciornă inactivă')
})
it('keeps canConfirm when backend clarify echoes the same draft and clears it if draft differs', async () => {
  vi.stubEnv('VITE_MOTI_OFFER', '1')
  const { send, result } = start()
  await send(
    'Creează o tabără „Delfinii”, la Sala Mare, 10.08.2030 - 15.08.2030, 20 locuri, 500 lei',
  )
  act(() => result.current.attach(new File(['x'], 'camp.png', { type: 'image/png' })))
  const echoedDraft = {
    kind: 'camp' as const,
    name: 'Delfinii',
    location: 'Sala Mare',
    startDate: '2030-08-10',
    endDate: '2030-08-15',
    capacity: 20,
    price: 500,
  }
  remoteOffer.mockResolvedValueOnce({
    status: 'clarify',
    draft: echoedDraft,
    reply:
      'Tabăra devine publică imediat după salvare. Scrie explicit „Creează și publică” sau „Publică tabăra” dacă ești de acord.',
  })
  await send('mergem mai departe')
  expect(result.current.canConfirm).toBe(true)
  await send('Creează și publică')
  expect(save).toHaveBeenCalledOnce()

  save.mockClear()
  await send(request)
  remoteOffer.mockResolvedValueOnce({
    status: 'clarify',
    draft: { ...echoedDraft, kind: 'course', capacity: 99 },
    reply:
      'Cursurile și activitățile se salvează ca ciornă inactivă, nu se publică direct. Scrie „Creează” sau „Salvează” dacă vrei să creez ciorna.',
  })
  await send('mergem mai departe')
  expect(result.current.canConfirm).toBe(false)
})
it.each(['nu publica', 'nu salva'])(
  'keeps draft without saving or cancelling on %s',
  async (phrase) => {
    const { send, result } = start()
    await send(request)
    await send(phrase)
    expect(result.current.turns.at(-1)?.text).toBe(
      'Nu am creat oferta; detaliile au rămas pregătite. Scrie ce vrei să modifici, confirmă din nou sau scrie „Anulează” ca să o oprești.',
    )
    expect(result.current.canConfirm).toBe(false)
    expect(result.current.canCancel).toBe(true)
    await send('Creează')
    expect(save).not.toHaveBeenCalled()
    expect(result.current.turns.at(-1)?.text).toContain('Oferta este încă pregătită.')
    expect(result.current.turns.at(-1)?.text).not.toContain('rezumat complet')
    expect(result.current.canConfirm).toBe(true)
    await send('Creează')
    expect(save).toHaveBeenCalledOnce()
  },
)
it('includes explicit save/cancel prompt on ready course and activity summaries', async () => {
  const { send, result } = start()
  await send(request)
  expect(result.current.turns.at(-1)?.text).toContain('Scrie „Creează” sau „Anulează”.')
})

import { act, renderHook } from '@testing-library/react'
import { beforeEach, expect, it, vi } from 'vitest'
import { useOfferChat } from './useOfferChat'
import { MotiSaveError, saveMotiOffer } from '@/api/moti-save'
vi.mock('@/api/moti-save', () => ({
  saveMotiOffer: vi.fn(),
  MotiSaveError: class extends Error {
    uncertain = false
  },
}))
const save = vi.mocked(saveMotiOffer)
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
  expect(result.current.turns.at(-1)?.text).toBe('Am oprit pregătirea ofertei.')
  await send('creează')
  expect(save).not.toHaveBeenCalled()
  expect(result.current.canConfirm).toBe(false)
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

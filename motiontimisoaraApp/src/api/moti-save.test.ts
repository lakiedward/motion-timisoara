import { beforeEach, expect, it, vi } from 'vitest'
import { saveMotiOffer, type MotiOfferInput } from './moti-save'

const { rpc, getSession, send, upload } = vi.hoisted(() => ({
  rpc: vi.fn(),
  getSession: vi.fn(),
  send: vi.fn(),
  upload: vi.fn(),
}))
vi.mock('@/lib/supabase', () => ({
  supabase: { storage: { from: () => ({ upload }) }, rpc, auth: { getSession } },
}))
vi.mock('@/lib/media', () => ({
  TIPURI_POZA: ['image/jpeg'],
  esteImagine: () => true,
  micsoreazaPoza: async (f: File) => f,
}))
const actor = '107db179-3c69-4f33-9902-d2e314825202'
const request = '207db179-3c69-4f33-9902-d2e314825202'
const id = '307db179-3c69-4f33-9902-d2e314825202'
const course: MotiOfferInput = {
  kind: 'course',
  name: 'Test',
  location: 'Pool',
  sport: 'Test',
  description: 'Test',
  capacity: 8,
  price: 25.01,
  weekday: 2,
  startTime: '09:00',
  endTime: '10:00',
}
const camp: MotiOfferInput = {
  kind: 'camp',
  name: 'Test',
  location: 'Pool',
  capacity: 8,
  price: 0,
  ageFrom: 0,
  ageTo: 17,
  adultPrice: 12,
  startDate: '2030-07-01',
  endDate: '2030-07-06',
  rules: ' Test ',
  hero: Object.assign(new File(['image'], 'photo.jpg', { type: 'image/jpeg' }), {
    arrayBuffer: async () => new ArrayBuffer(4),
  }),
}
const save = (input: MotiOfferInput, role = 'COACH') =>
  saveMotiOffer(input, request, actor + ':' + role)
beforeEach(() => {
  vi.resetAllMocks()
  getSession.mockResolvedValue({ data: { session: { user: { id: actor } } } })
  upload.mockResolvedValue({ error: null })
  rpc.mockReturnValue({ abortSignal: send })
  send.mockResolvedValue({ data: id, error: null })
})
it('uses the same key after a timeout and never asks to publish', async () => {
  send.mockRejectedValueOnce(new Error('timeout'))
  await expect(save(course)).rejects.toMatchObject({ uncertain: true })
  await expect(save(course)).resolves.toEqual({ id, path: '/coach/courses/' + id + '/edit' })
  expect(rpc.mock.calls[0]).toEqual(rpc.mock.calls[1])
  expect(rpc.mock.calls[0][1].p_offer).toMatchObject({ amount: 2501, weekday: 2 })
  expect(rpc.mock.calls[0][1].p_offer).not.toHaveProperty('active')
})
it('keeps camp rules, free child price and distinct adult price', async () => {
  await save(camp, 'CLUB')
  expect(rpc.mock.calls[0][1].p_offer).toMatchObject({
    rules: 'Test',
    ages: [{ amount: 0, age_to: 17 }],
    adult: { amount: 1200 },
  })
})
it('links the club activity to its edit route', async () => {
  await expect(
    save({ ...course, kind: 'activity', startDate: '2030-07-01', coach: 'Test' }, 'CLUB'),
  ).resolves.toMatchObject({ path: '/club/activities/' + id + '/edit' })
})
it('rejects invalid price, capacity, time, rule, date, age, club coach and session before writing', async () => {
  for (const input of [
    { ...course, price: 1.999 },
    { ...course, price: -1 },
    { ...course, capacity: 0 },
    { ...course, capacity: 1.5 },
    { ...course, endTime: '07:00' },
    { ...camp, rules: 'a'.repeat(8001) },
    { ...camp, endDate: '2030-02-31' },
    { ...camp, ageTo: 26 },
  ])
    await expect(save(input)).rejects.toMatchObject({ uncertain: false })
  await expect(save(course, 'CLUB')).rejects.toMatchObject({ uncertain: false })
  await expect(save(course, 'PARENT')).rejects.toMatchObject({ uncertain: false })
  getSession.mockResolvedValue({ data: { session: null } })
  await expect(save(course)).rejects.toMatchObject({ uncertain: false })
  expect(rpc).not.toHaveBeenCalled()
})
it('distinguishes refusal from ambiguous network results without exposing details', async () => {
  for (const [code, uncertain] of [
    ['42501', false],
    ['23514', false],
    ['', true],
  ]) {
    send.mockResolvedValueOnce({ error: { code, message: 'internal' } })
    await expect(save(course)).rejects.toMatchObject({
      uncertain,
      message: expect.not.stringContaining('internal'),
    })
  }
})
it('does not finalize without a cover and retries the same reserved path', async () => {
  await expect(save({ ...camp, hero: undefined })).rejects.toMatchObject({ uncertain: false })
  expect(rpc).not.toHaveBeenCalled()
  upload
    .mockRejectedValueOnce(new Error('offline'))
    .mockResolvedValueOnce({ error: { statusCode: '409' } })
  await expect(save(camp)).rejects.toMatchObject({ uncertain: true })
  expect(send).toHaveBeenCalledTimes(1)
  await expect(save(camp)).resolves.toMatchObject({ id })
  expect(upload.mock.calls[0][0]).toBe(upload.mock.calls[1][0])
  expect(rpc.mock.calls.map(([, args]) => args.p_prepare)).toEqual([true, true, false])
})

import { beforeEach, expect, it, vi } from 'vitest'
import { imageFile } from '@/test/image-files'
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
const actor = '107db179-3c69-4f33-9902-d2e314825202'
const request = '207db179-3c69-4f33-9902-d2e314825202'
const id = '307db179-3c69-4f33-9902-d2e314825202'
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
  hero: imageFile('photo.jpg', 'image/jpeg'),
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

it('refuses a renamed text file before reservation or upload', async () => {
  const hero = new File(['not a photo'], 'photo.jpg', { type: 'image/jpeg' })
  await expect(save({ ...camp, hero })).rejects.toMatchObject({ uncertain: false })
  expect(rpc).not.toHaveBeenCalled()
  expect(upload).not.toHaveBeenCalled()
})
it('recovers a lost final response with the same cover, request and camp', async () => {
  send.mockResolvedValueOnce({ data: id, error: null }).mockRejectedValueOnce(new Error('timeout'))
  await expect(save(camp)).rejects.toMatchObject({ uncertain: true })
  upload.mockResolvedValueOnce({ error: { statusCode: 'Duplicate' } })
  await expect(save(camp)).resolves.toEqual({ id, path: '/coach/camps/' + id + '/edit' })
  expect(rpc.mock.calls[1]).toEqual(rpc.mock.calls[3])
  expect(upload.mock.calls[0][0]).toBe(id + '/moti/cover.jpg')
  expect(upload.mock.calls[0][0]).toBe(upload.mock.calls[1][0])
  expect(rpc.mock.calls[1][1].p_offer).not.toHaveProperty('hero')
})

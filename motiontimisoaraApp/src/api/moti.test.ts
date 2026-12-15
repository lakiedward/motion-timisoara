import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

import { supabase } from '@/lib/supabase'
import { askMoti } from './moti'

vi.mock('@/lib/supabase', () => ({
  supabase: { functions: { invoke: vi.fn() } },
}))

const invoke = vi.mocked(supabase.functions.invoke)

beforeEach(() => {
  invoke.mockReset()
})

afterEach(() => {
  vi.unstubAllEnvs()
})

describe('askMoti', () => {
  test('makes no call while the AI switch is off', async () => {
    vi.stubEnv('VITE_MOTI_AI', '0')
    await expect(askMoti('ceva', 'locations')).resolves.toEqual({ status: 'unavailable' })
    expect(invoke).not.toHaveBeenCalled()
  })

  test('sends only the question and the screen key', async () => {
    vi.stubEnv('VITE_MOTI_AI', '1')
    invoke.mockResolvedValue({
      data: { status: 'match', guideId: 'club.location-new' },
      error: null,
    })
    await expect(askMoti('unde pun piscina', 'locations')).resolves.toEqual({
      status: 'match',
      guideId: 'club.location-new',
    })
    expect(invoke).toHaveBeenCalledWith('moti-guide', {
      body: { question: 'unde pun piscina', screen: 'locations' },
    })
  })

  test.each([
    [{ data: { status: 'clarify' }, error: null }, { status: 'clarify' }],
    [{ data: { status: 'none', guideId: 'club.x' }, error: null }, { status: 'none' }],
    [{ data: { status: 'sensitive' }, error: null }, { status: 'sensitive' }],
    [{ data: { status: 'match' }, error: null }, { status: 'unavailable' }],
    [
      { data: { status: 'open', url: 'https://evil.test' }, error: null },
      { status: 'unavailable' },
    ],
    [{ data: null, error: new Error('403') }, { status: 'unavailable' }],
  ])('maps %j to %j', async (response, reply) => {
    vi.stubEnv('VITE_MOTI_AI', '1')
    invoke.mockResolvedValue(response as never)
    await expect(askMoti('ceva', 'other')).resolves.toEqual(reply)
    expect(invoke).toHaveBeenCalledTimes(1)
  })

  test('a network failure keeps the local guide', async () => {
    vi.stubEnv('VITE_MOTI_AI', '1')
    invoke.mockRejectedValue(new Error('offline'))
    await expect(askMoti('ceva', 'other')).resolves.toEqual({ status: 'unavailable' })
    expect(invoke).toHaveBeenCalledTimes(1)
  })
})

test('askMoti adds as=club only for a coach acting as his club', async () => {
  vi.stubEnv('VITE_MOTI_AI', '1')
  invoke.mockResolvedValue({ data: { status: 'none' }, error: null } as never)
  await askMoti('ceva', 'other', 'club')
  await askMoti('ceva', 'other')
  expect(invoke.mock.calls.map(([, options]) => options)).toEqual([
    { body: { question: 'ceva', screen: 'other', as: 'club' } },
    { body: { question: 'ceva', screen: 'other' } },
  ])
})

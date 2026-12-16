import { beforeEach, expect, test, vi } from 'vitest'

import { createChild, getMyChildHealthPending, setChildHealthConsent } from './account'

const calls: { kind: string; name: string; payload?: unknown }[] = []
const results = new Map<string, { data: unknown; error: unknown }>()

vi.mock('@/lib/supabase', () => ({
  supabase: {
    auth: {
      getSession: async () => ({ data: { session: { user: { id: 'parent-1' } } } }),
    },
    rpc(name: string, args: unknown) {
      calls.push({ kind: 'rpc', name, payload: args })
      return Promise.resolve(results.get(name) ?? { data: null, error: null })
    },
    from(name: string) {
      const api: Record<string, unknown> = {}
      api.insert = (row: unknown) => {
        calls.push({ kind: 'insert', name, payload: row })
        return api
      }
      api.select = () => {
        calls.push({ kind: 'select', name })
        return api
      }
      api.single = () => Promise.resolve(results.get(name) ?? { data: null, error: null })
      api.then = (resolve: (value: unknown) => unknown) =>
        Promise.resolve(resolve(results.get(name) ?? { data: [], error: null }))
      return api
    },
  },
}))

beforeEach(() => {
  calls.length = 0
  results.clear()
})

test('a new child is saved without an automatic consent date', async () => {
  results.set('children', { data: { id: 'child-1' }, error: null })
  await createChild({ name: 'Ana', birth_date: '2018-01-01' })
  expect(calls[0]).toEqual({
    kind: 'insert',
    name: 'children',
    payload: { name: 'Ana', birth_date: '2018-01-01', parent_id: 'parent-1' },
  })
})

test('consent and withdrawal call the server with the current text version', async () => {
  results.set('set_child_health_consent', { data: '2026-12-16T10:00:00+00:00', error: null })
  expect(await setChildHealthConsent('child-1', true)).toBe('2026-12-16T10:00:00+00:00')
  results.set('set_child_health_consent', { data: null, error: null })
  expect(await setChildHealthConsent('child-1', false)).toBeNull()
  expect(calls.map((call) => call.payload)).toEqual([
    { p_child_id: 'child-1', p_given: true, p_version: '1.0' },
    { p_child_id: 'child-1', p_given: false, p_version: '1.0' },
  ])
})

test('a refused consent call is reported to the caller', async () => {
  const refusal = { code: 'P0002', hint: 'child_not_found', message: 'Copilul nu există' }
  results.set('set_child_health_consent', { data: null, error: refusal })
  await expect(setChildHealthConsent('child-2', true)).rejects.toBe(refusal)
})

test('pending health data is read from its own table', async () => {
  const row = { child_id: 'child-1', allergies: 'arahide' }
  results.set('child_health_pending', { data: [row], error: null })
  expect(await getMyChildHealthPending()).toEqual([row])
  expect(calls).toEqual([{ kind: 'select', name: 'child_health_pending' }])
})

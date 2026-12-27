import { vi } from 'vitest'

export const BAZIN = { id: 'loc-1', name: 'Bazin Olimpic', city: 'Timișoara', is_active: true }

export const server = {
  account: { id: 'u1', role: 'COACH' } as { id: string; role: string } | null,
  invoke: vi.fn(),
  writes: [] as string[],
  locationsFail: false,
  locations: [BAZIN],
}

export const answer = (data: unknown) => server.invoke.mockResolvedValueOnce({ data, error: null })

export function resetServer() {
  vi.stubEnv('VITE_MOTI_OFFER', '1')
  vi.stubEnv('VITE_MOTI_AI', '1')
  server.account = { id: 'u1', role: 'COACH' }
  server.invoke.mockReset()
  server.writes = []
  server.locationsFail = false
  server.locations = [BAZIN]
}

export const authMock = {
  useAuth: () => ({
    user: server.account && { name: 'Cont', email: 'x@y.test', ...server.account },
    loading: false,
  }),
}

function mockSupabase() {
  const rows = (table: string): unknown[] => {
    if (table === 'locations') return server.locations
    if (table === 'sports') return [{ id: 's1', name: 'Înot', code: 'swim' }]
    if (table === 'courses' || table === 'activities') return [{ id: 'new-1' }]
    if (table === 'club_coaches')
      return [{ coach_profile: { user_id: 'coach-1', profile: { name: 'Ana' } } }]
    return []
  }
  const query = (table: string) => {
    let one = false
    const chain: unknown = new Proxy(
      {},
      {
        get: (_target, method) => {
          if (method === 'then') {
            const failed = table === 'locations' && server.locationsFail
            const result = failed
              ? { data: null, error: new Error('rețea') }
              : { data: one ? (rows(table)[0] ?? null) : rows(table), error: null, count: 0 }
            return (done: (value: unknown) => void) => done(result)
          }
          return () => {
            if (['insert', 'update', 'upsert', 'delete'].includes(String(method)))
              server.writes.push(`${table}.${String(method)}`)
            if (method === 'single' || method === 'maybeSingle') one = true
            return chain
          }
        },
      },
    )
    return chain
  }
  return {
    supabase: {
      from: query,
      rpc: (name: string) => {
        if (name === 'my_club')
          return Promise.resolve({ data: [{ id: 'club-1', name: 'Club' }], error: null })
        server.writes.push(name)
        return Promise.resolve({ data: null, error: null })
      },
      storage: {
        from: (bucket: string) => {
          server.writes.push(`storage.${bucket}`)
          return {}
        },
      },
      auth: {
        getUser: async () => ({ data: { user: { id: server.account?.id } } }),
        getSession: async () => ({ data: { session: { user: { id: server.account?.id } } } }),
      },
      functions: { invoke: server.invoke },
    },
  }
}
export const supabaseMock = mockSupabase()

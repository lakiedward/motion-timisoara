import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'

import type { Child } from '@/api/account'

const KEY = 'sb-127-auth-token'
const connection = { up: true }
const sent: string[] = []

const encode = (value: object) =>
  btoa(JSON.stringify(value)).replace(/=+$/, '').replace(/\+/g, '-').replace(/\//g, '_')

function session(secondsLeft: number) {
  const exp = Math.floor(Date.now() / 1000) + secondsLeft
  return {
    access_token: `${encode({ alg: 'HS256', typ: 'JWT' })}.${encode({ sub: 'parent', exp })}.x`,
    refresh_token: 'refresh',
    expires_at: exp,
    expires_in: secondsLeft,
    token_type: 'bearer',
    user: { id: 'parent', aud: 'authenticated', app_metadata: {}, user_metadata: {} },
  }
}

async function server(input: RequestInfo | URL) {
  const { pathname } = new URL(input instanceof Request ? input.url : String(input))
  if (!connection.up) throw new TypeError('Failed to fetch')
  sent.push(pathname.split('/').at(-1)!)
  const body = pathname.endsWith('/token')
    ? session(3600)
    : pathname.endsWith('/delete_child_profile')
      ? { mode: 'deleted' }
      : { has_history: false, card_payment_pending: false, active_enrollments: [], version: 'v1' }
  return new Response(JSON.stringify(body), { headers: { 'Content-Type': 'application/json' } })
}

beforeEach(() => {
  vi.stubEnv('VITE_SUPABASE_URL', 'http://127.0.0.1:1')
  vi.stubEnv('VITE_SUPABASE_ANON_KEY', 'test')
  vi.stubGlobal('fetch', server)
  localStorage.setItem(KEY, JSON.stringify(session(3600)))
})

afterEach(async () => {
  const { supabase } = await import('@/lib/supabase')
  await supabase.auth.stopAutoRefresh()
  localStorage.clear()
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

test('with an expired session, a deletion pressed offline never reaches the server later', async () => {
  const { ChildDeleteDialog } = await import('./ChildDeleteDialog')
  render(
    <QueryClientProvider client={new QueryClient()}>
      <ChildDeleteDialog child={{ id: 'c1', name: 'Ana Spec' } as Child} onClose={vi.fn()} />
    </QueryClientProvider>,
  )
  const confirm = screen.getByRole('button', { name: 'Șterge profilul' })
  await waitFor(() => expect(confirm).toBeEnabled())
  const { supabase } = await import('@/lib/supabase')
  await supabase.auth.stopAutoRefresh()
  localStorage.setItem(KEY, JSON.stringify(session(-60)))
  const online = vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false)
  connection.up = false
  window.dispatchEvent(new Event('offline'))

  await userEvent.click(confirm)
  await new Promise((done) => setTimeout(done, 300))
  online.mockReturnValue(true)
  connection.up = true
  window.dispatchEvent(new Event('online'))
  await supabase.auth.getSession()
  await new Promise((done) => setTimeout(done, 2500))

  expect(sent).toContain('token')
  expect(sent).not.toContain('delete_child_profile')
  expect(confirm).toBeEnabled()
}, 20000)

import { act, render, screen } from '@testing-library/react'
import { useQuery } from '@tanstack/react-query'
import { QueryClientProvider } from '@tanstack/react-query'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { LoadAppUserResult, Role } from '@/api/auth'
import { RequireAuth } from '@/routes/guards'
import { AuthProvider } from './auth-context'
import { queryClient } from './query'

const mocks = vi.hoisted(() => ({
  load: vi.fn<() => Promise<LoadAppUserResult>>(),
  list: vi.fn<() => Promise<string>>(),
  open: vi.fn<() => Promise<string>>(),
  auth: null as null | ((event: string, session: { user: { id: string } } | null) => void),
}))
vi.mock('@/api/auth', () => ({
  loadAppUserResult: mocks.load,
  PROFILE_LOAD_ERROR: 'Profil indisponibil',
  confirmAccountActive: vi.fn(),
  signOutDisabledAccount: vi.fn(),
  roleHome: () => '/',
}))
vi.mock('./supabase', () => ({
  supabase: {
    auth: {
      onAuthStateChange: (callback: typeof mocks.auth) => {
        mocks.auth = callback
        return { data: { subscription: { unsubscribe: vi.fn() } } }
      },
    },
  },
}))

const account = (id: string, role: Role): LoadAppUserResult => ({
  status: 'ok',
  user: {
    id,
    name: id,
    email: `${id}@test.local`,
    role,
    phone: null,
    avatarUrl: null,
    needsProfileCompletion: false,
  },
})
const seen: string[] = []

function Private() {
  const list = useQuery({ queryKey: ['private-list'], queryFn: mocks.list, retry: false })
  const text = list.isError ? 'eroare' : (list.data ?? 'se încarcă')
  seen.push(text)
  return <p>{text}</p>
}
function Open() {
  const { data } = useQuery({ queryKey: ['open-list'], queryFn: mocks.open })
  return <p>{data ?? 'se încarcă oferta'}</p>
}
function mount(path = '/') {
  return render(
    <QueryClientProvider client={queryClient}>
      <AuthProvider>
        <MemoryRouter initialEntries={[path]}>
          <Routes>
            <Route element={<RequireAuth />}>
              <Route path="/" element={<Private />} />
            </Route>
            <Route path="/login" element={<p>Intră în cont</p>} />
            <Route path="/oferta" element={<Open />} />
          </Routes>
        </MemoryRouter>
      </AuthProvider>
    </QueryClientProvider>,
  )
}
async function session(event: string, id: string | null, role: Role = 'PARENT') {
  mocks.load.mockResolvedValue(id ? account(id, role) : { status: 'signed_out' })
  await act(async () => mocks.auth?.(event, id ? { user: { id } } : null))
}
function pending() {
  let settle!: (value: string) => void
  const promise = new Promise<string>((done) => (settle = done))
  return { promise, settle }
}

beforeEach(() => {
  vi.clearAllMocks()
  mocks.load.mockResolvedValue({ status: 'signed_out' })
  mocks.list.mockReset()
  mocks.open.mockReset()
  seen.length = 0
})
afterEach(() => queryClient.clear())

async function firstAccount(role: Role = 'PARENT') {
  mocks.list.mockResolvedValueOnce('lista A')
  mocks.load.mockResolvedValue(account('a', role))
  mount()
  await session('INITIAL_SESSION', 'a', role)
  await screen.findByText('lista A')
  seen.length = 0
}

it.each<Role>(['PARENT', 'COACH', 'CLUB', 'ADMIN'])(
  '%s: the next account starts with an empty memory',
  async (role) => {
    await firstAccount(role)
    await session('SIGNED_OUT', null)
    expect(queryClient.getQueryCache().getAll()).toEqual([])
    const slow = pending()
    mocks.list.mockReturnValueOnce(slow.promise)
    const view = screen.getByText('Intră în cont')
    expect(view).toBeInTheDocument()
    await session('SIGNED_IN', 'b', role)
    expect(queryClient.getQueryData(['private-list'])).toBeUndefined()
    await act(async () => slow.settle('lista B'))
    expect(seen).not.toContain('lista A')
  },
)

it('another account opened in a second tab replaces the first one at once', async () => {
  await firstAccount()
  const slow = pending()
  mocks.list.mockReturnValueOnce(slow.promise)
  await session('SIGNED_IN', 'b')
  expect(await screen.findByText('se încarcă')).toBeInTheDocument()
  await act(async () => slow.settle('lista B'))
  expect(await screen.findByText('lista B')).toBeInTheDocument()
  expect(seen).not.toContain('lista A')
})

it('a failed first read of the next account shows only the error', async () => {
  await firstAccount()
  mocks.list.mockRejectedValueOnce(new Error('rețea'))
  await session('SIGNED_IN', 'b')
  expect(await screen.findByText('eroare')).toBeInTheDocument()
  expect(seen).not.toContain('lista A')
})

it('a read started by the first account cannot fill the memory of the next one', async () => {
  await firstAccount()
  const late = pending()
  mocks.list.mockReturnValueOnce(late.promise).mockResolvedValueOnce('lista B')
  await act(async () => void queryClient.invalidateQueries({ queryKey: ['private-list'] }))
  await session('SIGNED_IN', 'b')
  expect(await screen.findByText('lista B')).toBeInTheDocument()
  seen.length = 0
  await act(async () => late.settle('lista A'))
  expect(screen.getByText('lista B')).toBeInTheDocument()
  expect(queryClient.getQueryData(['private-list'])).toBe('lista B')
  expect(seen).not.toContain('lista A')
})

it('a session found to belong to someone else empties the memory without an event', async () => {
  await firstAccount()
  mocks.load.mockResolvedValue(account('b', 'PARENT'))
  await act(async () => mocks.auth?.('TOKEN_REFRESHED', { user: { id: 'a' } }))
  expect(await screen.findByText('Profil indisponibil')).toBeInTheDocument()
  expect(queryClient.getQueryCache().getAll()).toEqual([])
})

it('renewing the session of the same account keeps what was loaded', async () => {
  await firstAccount()
  await session('TOKEN_REFRESHED', 'a')
  expect(screen.getByText('lista A')).toBeInTheDocument()
  expect(mocks.list).toHaveBeenCalledTimes(1)
})

it('a public page stays open and reads its data again', async () => {
  mocks.load.mockResolvedValue(account('a', 'PARENT'))
  mocks.open.mockResolvedValueOnce('oferta 1').mockResolvedValueOnce('oferta 2')
  mount('/oferta')
  await session('INITIAL_SESSION', 'a')
  await screen.findByText('oferta 1')
  await session('SIGNED_OUT', null)
  expect(await screen.findByText('oferta 2')).toBeInTheDocument()
  expect(queryClient.getQueryData(['open-list'])).toBe('oferta 2')
})

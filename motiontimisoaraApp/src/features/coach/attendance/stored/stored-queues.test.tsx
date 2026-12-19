import { act, render, waitFor } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { toast } from 'sonner'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'

import { AttendanceError } from '@/api/attendance'
import { AttendanceProvider } from '../AttendanceProvider'
import type { ScanEntry } from '../attendance-queue'
import { keptAfterLeaving, keptScans } from './scan-retention'

const mocks = vi.hoisted(() => ({
  auth: { user: null, loading: false, profileError: null } as Record<string, unknown>,
  saved: new Map<string, string>(),
  set: vi.fn(),
  send: vi.fn(),
}))
vi.mock('@/lib/auth-context', () => ({ useAuth: () => mocks.auth }))
vi.mock('@/api/attendance', async (original) => ({
  ...(await original<typeof import('@/api/attendance')>()),
  recordAttendance: mocks.send,
}))
vi.mock('@capacitor/app', () => ({
  App: { addListener: vi.fn(async () => ({ remove: vi.fn() })) },
}))
vi.mock('@capacitor/preferences', () => ({
  Preferences: {
    keys: async () => ({ keys: [...mocks.saved.keys()] }),
    get: async ({ key }: { key: string }) => ({ value: mocks.saved.get(key) ?? null }),
    set: mocks.set,
  },
}))
vi.mock('sonner', () => ({ toast: { info: vi.fn(() => 'unsent'), dismiss: vi.fn() } }))

const unsent =
  'Ai scanări de prezență netrimise. Rămân pe acest dispozitiv și se trimit când intri din nou în acest cont, cu internet.'
const scan = (state: ScanEntry['state'], patch: Partial<ScanEntry> = {}): ScanEntry => ({
  id: crypto.randomUUID(),
  occurrenceId: '00000000-0000-4000-8000-000000000001',
  label: 'Înot',
  capturedAt: new Date().toISOString(),
  token: state === 'confirmed' ? undefined : crypto.randomUUID().replaceAll('-', ''),
  state,
  message: state === 'confirmed' ? 'Ana Fictivă · Prezent confirmat' : state,
  ...patch,
})
const keyOf = (id: string) => `motion.attendance.v1.${id}`
const save = (id: string, entries: ScanEntry[]) =>
  mocks.saved.set(keyOf(id), JSON.stringify({ version: 1, entries }))
const stored = (id: string): ScanEntry[] => JSON.parse(mocks.saved.get(keyOf(id))!).entries
const states = (id: string) => stored(id).map((entry) => entry.state)
const coach = (id: string) => ({ user: { id, role: 'COACH' }, loading: false, profileError: null })
const signedOut = { user: null, loading: false, profileError: null }

function open(auth: object) {
  mocks.auth = { ...auth }
  const client = new QueryClient()
  const tree = () => (
    <QueryClientProvider client={client}>
      <AttendanceProvider>
        <p>Aplicația</p>
      </AttendanceProvider>
    </QueryClientProvider>
  )
  const view = render(tree())
  return {
    ...view,
    become: (next: object) => {
      mocks.auth = { ...next }
      act(() => view.rerender(tree()))
    },
  }
}

beforeEach(() => {
  vi.clearAllMocks()
  mocks.saved.clear()
  mocks.set.mockImplementation(async ({ key, value }: { key: string; value: string }) => {
    mocks.saved.set(key, value)
  })
  mocks.send.mockRejectedValue(new AttendanceError('Offline', true))
})
afterEach(() => vi.useRealTimers())

test('each kind of scan has its own term, by the Romanian day', () => {
  const now = new Date('2026-12-21T22:30:00Z')
  const kept = [
    scan('pending', { capturedAt: '2026-01-01T10:00:00Z' }),
    scan('rejected', { capturedAt: '2026-11-21T22:30:01Z' }),
    scan('confirmed', { capturedAt: '2026-12-21T22:00:00Z' }),
    scan('confirmed', {
      capturedAt: '2026-12-20T10:00:00Z',
      confirmedAt: '2026-12-21T22:10:00Z',
    }),
  ]
  const gone = [
    scan('rejected', { capturedAt: '2026-11-21T22:30:00Z' }),
    scan('confirmed', { capturedAt: '2026-12-21T21:59:59Z' }),
  ]
  expect(keptScans([...kept, ...gone], now)).toEqual(kept)
  expect(keptAfterLeaving([...kept, ...gone], now)).toEqual(kept.slice(0, 2))
})

test('signing out offline removes confirmed scans, keeps unsent ones and says so', async () => {
  save('out', [scan('confirmed'), scan('pending'), scan('rejected')])
  const app = open(coach('out'))
  await waitFor(() => expect(mocks.send).toHaveBeenCalledTimes(1))
  expect(states('out')).toEqual(['confirmed', 'pending', 'rejected'])
  app.become(signedOut)
  await waitFor(() => expect(states('out')).toEqual(['pending', 'rejected']))
  await waitFor(() =>
    expect(toast.info).toHaveBeenCalledExactlyOnceWith(unsent, { duration: 15_000 }),
  )
  const [waiting] = stored('out')
  mocks.send.mockResolvedValue({ success: true, outcome: 'recorded', childName: 'Ana Fictivă' })
  app.become(coach('out'))
  await waitFor(() => expect(states('out')).toEqual(['confirmed', 'rejected']))
  expect(mocks.send.mock.lastCall![0]).toMatchObject({
    requestId: waiting.id,
    qrToken: waiting.token,
  })
})

test('signing out also reports an unsent scan saved by another tab', async () => {
  save('shared', [scan('confirmed')])
  const app = open(coach('shared'))
  await act(async () => {})
  save('shared', [scan('confirmed'), scan('pending')])
  app.become(signedOut)
  await waitFor(() => expect(toast.info).toHaveBeenCalledOnce())
  expect(states('shared')).toEqual(['pending'])
})

test('the message about unsent scans closes when an account signs in', async () => {
  save('leaving', [scan('pending')])
  const app = open(coach('leaving'))
  await waitFor(() => expect(mocks.send).toHaveBeenCalled())
  app.become(signedOut)
  await waitFor(() => expect(toast.info).toHaveBeenCalledOnce())
  expect(toast.dismiss).not.toHaveBeenCalled()
  app.become({ ...signedOut, user: { id: 'parent', role: 'PARENT' } })
  expect(toast.dismiss).toHaveBeenCalledExactlyOnceWith('unsent')
  app.become(coach('other'))
  expect(toast.info).toHaveBeenCalledOnce()
})

test('switching accounts cleans the first one, and nothing unsent means no message', async () => {
  save('first', [scan('confirmed')])
  save('second', [scan('confirmed')])
  const app = open(coach('first'))
  await waitFor(() => expect(states('second')).toEqual([]))
  expect(states('first')).toEqual(['confirmed'])
  app.become(coach('second'))
  await waitFor(() => expect(states('first')).toEqual([]))
  expect(toast.info).not.toHaveBeenCalled()
})

test('an unreadable profile is not a sign-out', async () => {
  save('kept', [scan('confirmed'), scan('pending')])
  const app = open(coach('kept'))
  await waitFor(() => expect(mocks.send).toHaveBeenCalled())
  app.become({ ...signedOut, profileError: 'Offline' })
  await act(async () => {})
  expect(states('kept')).toEqual(['confirmed', 'pending'])
  expect(toast.info).not.toHaveBeenCalled()
})

test('an answer that arrives after sign-out never writes the name', async () => {
  let answer!: (value: object) => void
  mocks.send.mockImplementation(() => new Promise((done) => (answer = done)))
  save('late', [scan('pending')])
  const app = open(coach('late'))
  await waitFor(() => expect(mocks.send).toHaveBeenCalled())
  app.become(signedOut)
  await act(async () => answer({ success: true, outcome: 'recorded', childName: 'Ana Fictivă' }))
  await waitFor(() => expect(states('late')).toEqual([]))
  expect(JSON.stringify(mocks.set.mock.calls)).not.toContain('Ana Fictivă')
})

test('a list saved earlier is cleaned at the next opening, also when signed out', async () => {
  const yesterday = new Date(Date.now() - 86_400_000).toISOString()
  save('old', [scan('confirmed', { capturedAt: yesterday }), scan('pending')])
  save('gone', [scan('confirmed'), scan('pending')])
  open(coach('old')).unmount()
  await waitFor(() => expect(states('old')).toEqual(['pending']))
  await waitFor(() => expect(states('gone')).toEqual(['pending']))
  save('visitor', [scan('confirmed')])
  open(signedOut)
  await waitFor(() => expect(states('visitor')).toEqual([]))
  expect(toast.info).not.toHaveBeenCalled()
})

test('opening offline on another day cleans every saved list, with the profile unread', async () => {
  const yesterday = new Date(Date.now() - 86_400_000).toISOString()
  save('offline', [
    scan('confirmed', { capturedAt: yesterday }),
    scan('confirmed'),
    scan('pending', { capturedAt: yesterday }),
  ])
  const app = open({ ...signedOut, profileError: 'Offline' })
  await waitFor(() => expect(states('offline')).toEqual(['confirmed', 'pending']))
  app.become(coach('offline'))
  await waitFor(() => expect(mocks.send).toHaveBeenCalled())
  expect(states('offline')).toEqual(['confirmed', 'pending'])
  expect(toast.info).not.toHaveBeenCalled()
})

test('a failed cleanup keeps the name out of later saves', async () => {
  save('stuck', [scan('confirmed'), scan('pending')])
  const app = open(coach('stuck'))
  await waitFor(() => expect(mocks.send).toHaveBeenCalled())
  mocks.set.mockRejectedValueOnce(new Error('Disk full'))
  app.become(signedOut)
  await waitFor(() => expect(mocks.set).toHaveBeenCalledTimes(1))
  expect(states('stuck')).toEqual(['confirmed', 'pending'])
  mocks.send.mockRejectedValue(new AttendanceError('Nu este înscris', false, 'NOT_ENROLLED'))
  app.become(coach('stuck'))
  await waitFor(() => expect(states('stuck')).toEqual(['rejected']))
})

test('a page left open past midnight drops yesterday’s confirmed scans', async () => {
  save('open', [scan('confirmed')])
  open(coach('open'))
  await act(async () => {})
  expect(states('open')).toEqual(['confirmed'])
  vi.useFakeTimers({ toFake: ['Date'], now: Date.now() + 86_400_000 })
  act(() => void window.dispatchEvent(new Event('online')))
  await waitFor(() => expect(states('open')).toEqual([]))
})

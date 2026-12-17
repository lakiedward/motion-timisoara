import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom'
import { beforeEach, expect, test, vi } from 'vitest'

import { getMyClub } from '@/api/club'
import CoachLayout from '@/features/coach/CoachLayout'
import ClubLayout from '@/features/club/ClubLayout'
import { portalHome, readPortalView } from './portal-view'
import { useActingAs } from './use-acting-as'

const auth = vi.hoisted(() => ({
  user: null as null | { id: string; role: string; name: string },
}))

vi.mock('@/api/club', () => ({ getMyClub: vi.fn() }))
vi.mock('@/layout/native/native-runtime', () => ({ usesNativeNavigation: () => false }))
vi.mock('@/lib/auth-context', () => ({
  useAuth: () => ({ user: auth.user, loading: false, profileError: null, refresh: vi.fn() }),
}))

const myClub = vi.mocked(getMyClub)

function Where() {
  const { pathname } = useLocation()
  const { view } = useActingAs()
  return (
    <p data-testid="where">
      {pathname} {view ?? 'none'}
    </p>
  )
}

function renderAt(path: string) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  client.setQueryDefaults(['notification-inbox'], { enabled: false })
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[path]}>
        <Routes>
          <Route element={<CoachLayout />}>
            <Route path="/coach" element={<Where />} />
          </Route>
          <Route element={<ClubLayout />}>
            <Route path="/club" element={<Where />} />
          </Route>
          <Route path="/cont" element={<Where />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  )
}

beforeEach(() => {
  myClub.mockReset()
  window.localStorage.clear()
})

test('a club account sees no switch and the club is not read again', async () => {
  auth.user = { id: 'club-user', role: 'CLUB', name: 'Club Owner' }
  renderAt('/club')
  expect(await screen.findByTestId('where')).toHaveTextContent('/club club')
  expect(screen.queryByTestId('portal-view-switch')).not.toBeInTheDocument()
  expect(myClub).not.toHaveBeenCalled()
})

test('a coach without a club sees exactly the coach panel without a switch', async () => {
  auth.user = { id: 'coach-2', role: 'COACH', name: 'Marcel Coach' }
  myClub.mockResolvedValue(null)
  renderAt('/coach')
  expect(await screen.findByTestId('where')).toHaveTextContent('/coach coach')
  await vi.waitFor(() => expect(myClub).toHaveBeenCalled())
  expect(screen.queryByTestId('portal-view-switch')).not.toBeInTheDocument()
})

test('a coach who owns a club switches to the club view and the device remembers it', async () => {
  auth.user = { id: 'coach-1', role: 'COACH', name: 'Titi Coach' }
  myClub.mockResolvedValue({ id: 'club-1', name: 'Triatlon Team' } as never)
  const user = userEvent.setup()
  const view = renderAt('/coach')
  const coach = await screen.findByRole('button', { name: 'Antrenor' })
  expect(coach).toHaveAttribute('aria-pressed', 'true')
  await user.click(screen.getByRole('button', { name: 'Club' }))
  expect(screen.getByTestId('where')).toHaveTextContent('/club club')
  expect(screen.getByRole('button', { name: 'Club' })).toHaveAttribute('aria-pressed', 'true')
  expect(readPortalView('coach-1')).toBe('club')
  expect(portalHome({ id: 'coach-1', role: 'COACH' })).toBe('/club')
  view.unmount()

  renderAt('/cont')
  await vi.waitFor(() => expect(screen.getByTestId('where')).toHaveTextContent('/cont club'))
  expect(readPortalView('coach-2')).toBeNull()
})

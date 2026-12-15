import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { beforeEach, expect, test, vi } from 'vitest'

import { createOwnClub, CreateOwnClubError } from '@/api/coach-registration/own-club'
import { ClubApprovalGate } from '@/features/club/ClubApproval'
import CreateOwnClubPage from './CreateOwnClubPage'
import { readPortalView } from './portal-view'

const state = vi.hoisted(() => ({ club: null as null | Record<string, unknown> }))

vi.mock('@/api/sports', () => ({ fetchSports: vi.fn().mockResolvedValue([]) }))
vi.mock('@/api/club', () => ({ getMyClub: vi.fn(async () => state.club) }))
vi.mock('@/api/coach-registration/own-club', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/api/coach-registration/own-club')>()),
  createOwnClub: vi.fn(),
}))
vi.mock('@/lib/auth-context', () => ({
  useAuth: () => ({
    user: { id: 'coach-1', role: 'COACH', name: 'Titi Coach', phone: '0722000000' },
    loading: false,
    profileError: null,
    refresh: vi.fn(),
  }),
}))

const create = vi.mocked(createOwnClub)

function renderPage() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={['/coach/club-nou']}>
        <Routes>
          <Route path="/coach/club-nou" element={<CreateOwnClubPage />} />
          <Route element={<ClubApprovalGate />}>
            <Route path="/club" element={<p>Panoul clubului</p>} />
          </Route>
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  )
}

async function fillAndSubmit() {
  const user = userEvent.setup()
  await user.type(await screen.findByLabelText('Nume club'), 'Triatlon Team Timișoara')
  await user.type(screen.getByLabelText('CUI'), 'RO49252540')
  await user.click(screen.getByRole('button', { name: 'Creează clubul' }))
}

beforeEach(() => {
  state.club = null
  create.mockReset()
  window.localStorage.clear()
})

test('a created club opens the club view in its pending approval state', async () => {
  create.mockImplementation(async () => {
    state.club = { id: 'club-1', name: 'Triatlon Team Timișoara', approved_at: null }
    return { clubId: 'club-1', clubName: 'Triatlon Team Timișoara', companyVerified: true }
  })
  renderPage()
  await fillAndSubmit()
  expect(await screen.findByText('Clubul tău așteaptă aprobarea')).toBeInTheDocument()
  expect(create).toHaveBeenCalledWith({
    clubName: 'Triatlon Team Timișoara',
    phone: '0722000000',
    companyCui: '49252540',
    clubCity: undefined,
    sportIds: [],
  })
  expect(readPortalView('coach-1')).toBe('club')
})

test('a coach who already owns a club sees the 409 message', async () => {
  create.mockRejectedValue(
    new CreateOwnClubError('Contul tău are deja un club.', 'CLUB_ALREADY_OWNED'),
  )
  renderPage()
  await fillAndSubmit()
  expect(await screen.findByRole('alert')).toHaveTextContent('Contul tău are deja un club.')
})

test('a CUI refused by ANAF shows the 422 message on the CUI field', async () => {
  create.mockRejectedValue(
    new CreateOwnClubError('CUI-ul nu apare în registrul ANAF.', 'CUI_NOT_FOUND'),
  )
  renderPage()
  await fillAndSubmit()
  expect(await screen.findByText('CUI-ul nu apare în registrul ANAF.')).toBeInTheDocument()
  expect(screen.getByLabelText('CUI')).toHaveAttribute('aria-invalid', 'true')
})

test('a coach who already owns a club is sent to the club view', async () => {
  state.club = { id: 'club-1', name: 'Triatlon Team', approved_at: '2026-12-15T10:00:00Z' }
  renderPage()
  expect(await screen.findByText('Panoul clubului')).toBeInTheDocument()
})

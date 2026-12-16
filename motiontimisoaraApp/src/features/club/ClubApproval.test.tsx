import { fireEvent, render, screen } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { vi } from 'vitest'

import { ClubApprovalGate, ClubDecisionNotice } from './ClubApproval'
import { clubDecision } from './club-decision'
import { getMyClub, type Club } from '@/api/club'

vi.mock('@/api/club', () => ({ getMyClub: vi.fn() }))

const mockedClub = vi.mocked(getMyClub)

function renderGate() {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={['/club/courses']}>
        <Routes>
          <Route element={<ClubApprovalGate />}>
            <Route path="/club/courses" element={<div>pagina cursuri</div>} />
          </Route>
          <Route path="/club/profile" element={<div>pagina profil</div>} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  )
}

const club = (approved_at: string | null) => ({ id: 'c1', name: 'Club Nou', approved_at }) as Club

beforeEach(() => vi.clearAllMocks())

test('un club în așteptare vede ecranul de aprobare în locul paginii', async () => {
  mockedClub.mockResolvedValue(club(null))
  renderGate()
  expect(
    await screen.findByRole('heading', { level: 1, name: 'Clubul tău așteaptă aprobarea' }),
  ).toBeInTheDocument()
  expect(screen.getByText(/datele clubului Club Nou/)).toBeInTheDocument()
  expect(screen.queryByText('pagina cursuri')).not.toBeInTheDocument()
  expect(screen.getByRole('link', { name: 'Completează profilul clubului' })).toHaveAttribute(
    'href',
    '/club/profile',
  )
})

test('un club aprobat vede pagina cerută', async () => {
  mockedClub.mockResolvedValue(club('2026-10-21T10:00:00Z'))
  renderGate()
  expect(await screen.findByText('pagina cursuri')).toBeInTheDocument()
  expect(screen.queryByText('Clubul tău așteaptă aprobarea')).not.toBeInTheDocument()
})

test('o eroare la încărcarea clubului nu deschide poarta și permite reîncercarea', async () => {
  mockedClub.mockRejectedValueOnce(new Error('offline')).mockResolvedValueOnce(club(null))
  renderGate()
  expect(await screen.findByText('Nu am putut încărca clubul.')).toBeInTheDocument()
  expect(screen.queryByText('pagina cursuri')).not.toBeInTheDocument()
  fireEvent.click(screen.getByRole('button', { name: 'Reîncearcă' }))
  expect(
    await screen.findByRole('heading', { level: 1, name: 'Clubul tău așteaptă aprobarea' }),
  ).toBeInTheDocument()
  expect(screen.queryByText('pagina cursuri')).not.toBeInTheDocument()
})

const decided = (rejection_kind: 'REJECTED' | 'WITHDRAWN') =>
  ({
    id: 'c1',
    name: 'Club Nou',
    approved_at: null,
    rejected_at: '2026-12-15T22:30:00Z',
    rejection_kind,
    rejection_reason: 'Lipsesc datele firmei și adresa bazei.',
  }) as Club

test('un club respins vede motivul și ce poate face mai departe', async () => {
  mockedClub.mockResolvedValue(decided('REJECTED'))
  renderGate()
  expect(
    await screen.findByRole('heading', { level: 1, name: 'Clubul tău a fost respins' }),
  ).toBeInTheDocument()
  // 22:30 UTC on 15 Dec is already 16 Dec in Romania
  expect(screen.getByText(/a respins clubul Club Nou pe 16.12.2026/)).toBeInTheDocument()
  expect(screen.getByText('Lipsesc datele firmei și adresa bazei.')).toBeInTheDocument()
  expect(screen.getByText(/Corectează datele din profilul clubului/)).toBeInTheDocument()
  expect(screen.getByRole('link', { name: 'Corectează profilul clubului' })).toHaveAttribute(
    'href',
    '/club/profile',
  )
  expect(screen.getByRole('link', { name: 'Scrie-ne' })).toHaveAttribute('href', '/contact')
  expect(screen.queryByText('Clubul tău așteaptă aprobarea')).not.toBeInTheDocument()
  expect(screen.queryByText('pagina cursuri')).not.toBeInTheDocument()
})

test('un club cu aprobarea retrasă vede motivul și ce se întâmplă cu înscrierile', async () => {
  mockedClub.mockResolvedValue(decided('WITHDRAWN'))
  renderGate()
  expect(
    await screen.findByRole('heading', { level: 1, name: 'Aprobarea clubului a fost retrasă' }),
  ).toBeInTheDocument()
  expect(screen.getByText(/înscrierile existente rămân/)).toBeInTheDocument()
  expect(screen.getByText('Lipsesc datele firmei și adresa bazei.')).toBeInTheDocument()
  expect(screen.queryByText('pagina cursuri')).not.toBeInTheDocument()
})

test('clubDecision ignoră un club aprobat sau fără motiv', () => {
  expect(
    clubDecision({
      approved_at: '2026-12-01',
      rejected_at: null,
      rejection_kind: 'REJECTED',
      rejection_reason: 'x'.repeat(12),
    }),
  ).toBeNull()
  expect(
    clubDecision({
      approved_at: null,
      rejected_at: null,
      rejection_kind: null,
      rejection_reason: null,
    }),
  ).toBeNull()
})

test('anunțul de pe profil apare doar pentru un club respins', async () => {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  mockedClub.mockResolvedValue(decided('REJECTED'))
  render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter>
        <ClubDecisionNotice />
      </MemoryRouter>
    </QueryClientProvider>,
  )
  expect(
    await screen.findByRole('heading', { level: 2, name: 'Clubul tău a fost respins' }),
  ).toBeInTheDocument()
  expect(screen.getByText('Lipsesc datele firmei și adresa bazei.')).toBeInTheDocument()
  expect(screen.getByRole('link', { name: 'Scrie-ne' })).toHaveAttribute('href', '/contact')
})

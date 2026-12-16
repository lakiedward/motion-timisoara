import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { vi } from 'vitest'

import { ClubApprovalGate, ClubDecisionNotice } from './ClubApproval'
import { ownClubDecision } from './club-decision'
import { getMyClub, resubmitClub, type Club } from '@/api/club'
import { toast } from 'sonner'

vi.mock('@/api/club', () => ({ getMyClub: vi.fn(), resubmitClub: vi.fn() }))
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }))

const mockedClub = vi.mocked(getMyClub)
const mockedResubmit = vi.mocked(resubmitClub)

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
  expect(screen.getByText(/a respins clubul Club Nou pe 16.12.2026/)).toBeInTheDocument()
  expect(screen.getByText('Lipsesc datele firmei și adresa bazei.')).toBeInTheDocument()
  expect(screen.getByText(/apoi retrimite clubul la verificare/)).toBeInTheDocument()
  expect(screen.getByRole('link', { name: 'Corectează profilul clubului' })).toHaveAttribute(
    'href',
    '/club/profile',
  )
  expect(screen.getByRole('button', { name: 'Retrimite la verificare' })).toBeEnabled()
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

test('retrimiterea readuce clubul în așteptare', async () => {
  mockedClub.mockResolvedValueOnce(decided('REJECTED')).mockResolvedValue(club(null))
  mockedResubmit.mockResolvedValue(undefined)
  renderGate()
  fireEvent.click(await screen.findByRole('button', { name: 'Retrimite la verificare' }))
  expect(
    await screen.findByRole('heading', { level: 1, name: 'Clubul tău așteaptă aprobarea' }),
  ).toBeInTheDocument()
  expect(mockedResubmit).toHaveBeenCalledWith('c1')
  expect(toast.success).toHaveBeenCalledWith('Clubul a fost retrimis la verificare.')
})

test('o retrimitere refuzată arată motivul și reîncarcă clubul', async () => {
  mockedClub.mockResolvedValue(decided('REJECTED'))
  mockedResubmit.mockRejectedValue(new Error('Clubul a fost deja retrimis la verificare.'))
  renderGate()
  fireEvent.click(await screen.findByRole('button', { name: 'Retrimite la verificare' }))
  await waitFor(() =>
    expect(toast.error).toHaveBeenCalledWith('Clubul a fost deja retrimis la verificare.'),
  )
  await waitFor(() => expect(mockedClub).toHaveBeenCalledTimes(2))
})

test('un dublu-clic rapid trimite o singură cerere de retrimitere', async () => {
  mockedClub.mockResolvedValue(decided('REJECTED'))
  let finish: () => void = () => {}
  mockedResubmit.mockImplementation(() => new Promise<void>((resolve) => (finish = resolve)))
  renderGate()
  const button = await screen.findByRole('button', { name: 'Retrimite la verificare' })
  act(() => {
    button.click()
    button.click()
  })
  expect(await screen.findByRole('button', { name: 'Se retrimite…' })).toBeDisabled()
  expect(mockedResubmit).toHaveBeenCalledTimes(1)
  await act(async () => finish())
  expect(toast.error).not.toHaveBeenCalled()
})

test('după o retrimitere reușită, club_not_rejected nu mai apare ca eroare', async () => {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  mockedClub.mockResolvedValue(decided('REJECTED'))
  mockedResubmit.mockResolvedValueOnce(undefined).mockRejectedValueOnce(
    new Error('Clubul a fost deja retrimis la verificare.', {
      cause: { hint: 'club_not_rejected' },
    }),
  )
  render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter>
        <ClubDecisionNotice />
      </MemoryRouter>
    </QueryClientProvider>,
  )
  fireEvent.click(await screen.findByRole('button', { name: 'Retrimite la verificare' }))
  await waitFor(() => expect(toast.success).toHaveBeenCalledTimes(1))
  fireEvent.click(await screen.findByRole('button', { name: 'Retrimite la verificare' }))
  await waitFor(() => expect(mockedResubmit).toHaveBeenCalledTimes(2))
  await waitFor(() =>
    expect(screen.getByRole('button', { name: 'Retrimite la verificare' })).toBeEnabled(),
  )
  expect(toast.error).not.toHaveBeenCalled()
})

test('ownClubDecision ignoră un club aprobat sau fără motiv', () => {
  expect(
    ownClubDecision({
      approved_at: '2026-12-01',
      rejected_at: null,
      rejection_kind: 'REJECTED',
      rejection_reason: 'x'.repeat(12),
    }),
  ).toBeNull()
  expect(
    ownClubDecision({
      approved_at: null,
      rejected_at: null,
      rejection_kind: null,
      rejection_reason: null,
    }),
  ).toBeNull()
})

test('anunțul de pe profil arată motivul și butonul de retrimitere', async () => {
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
  expect(screen.getByRole('button', { name: 'Retrimite la verificare' })).toBeEnabled()
})

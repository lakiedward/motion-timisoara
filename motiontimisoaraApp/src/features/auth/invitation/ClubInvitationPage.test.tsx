import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom'
import { beforeEach, expect, test, vi } from 'vitest'

import {
  joinClubByInvitation,
  previewClubInvitation,
} from '@/api/coach-registration/club-membership'
import { useAuth } from '@/lib/auth-context'
import { saveCoachInvitationDraft } from '../coach/invitation-draft'
import ClubInvitationPage from './ClubInvitationPage'

vi.mock('@/api/coach-registration/club-membership', () => ({
  previewClubInvitation: vi.fn(),
  joinClubByInvitation: vi.fn(),
}))
vi.mock('@/lib/auth-context', () => ({ useAuth: vi.fn() }))
vi.mock('../coach/invitation-draft', () => ({ saveCoachInvitationDraft: vi.fn() }))
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }))

const preview = vi.mocked(previewClubInvitation)
const join = vi.mocked(joinClubByInvitation)
const auth = vi.mocked(useAuth)
const saveDraft = vi.mocked(saveCoachInvitationDraft)

function Where() {
  const location = useLocation()
  return <p data-testid="where">{location.pathname + location.search}</p>
}

function signedIn(role: 'COACH' | 'PARENT' | 'CLUB' | 'ADMIN' | null) {
  auth.mockReturnValue({
    user: role ? ({ id: 'u1', role } as never) : null,
    loading: false,
    profileError: null,
    refresh: vi.fn(),
  } as never)
}

function renderPage(path = '/invitatie/ABCD-2345') {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[path]}>
        <Routes>
          <Route path="/invitatie/:code" element={<ClubInvitationPage />} />
          <Route path="*" element={<Where />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  )
}

beforeEach(() => {
  vi.clearAllMocks()
  preview.mockResolvedValue({ status: 'valid', clubName: 'Triatlon Team Timișoara' })
  saveDraft.mockResolvedValue(undefined)
  signedIn(null)
})

test('a signed-out visitor sees the club and can create a coach account with the code', async () => {
  renderPage()
  expect(
    await screen.findByText(
      'Clubul Triatlon Team Timișoara te invită să te înscrii în Motion România ca antrenor.',
    ),
  ).toBeInTheDocument()
  fireEvent.click(screen.getByRole('button', { name: 'Creează cont de antrenor' }))
  await waitFor(() => expect(screen.getByTestId('where')).toHaveTextContent('/register-coach'))
  expect(saveDraft).toHaveBeenCalledWith('ABCD-2345')
  expect(preview).toHaveBeenCalledWith('ABCD-2345')
})

test('"Am deja cont" logs in and returns to the invitation', async () => {
  renderPage()
  fireEvent.click(await screen.findByRole('link', { name: 'Am deja cont' }))
  expect(screen.getByTestId('where')).toHaveTextContent(
    '/login?returnUrl=%2Finvitatie%2FABCD-2345',
  )
})

test('a signed-in coach joins the club in one tap', async () => {
  signedIn('COACH')
  join.mockResolvedValue({ clubId: 'c1', clubName: 'Triatlon Team Timișoara', alreadyMember: false })
  renderPage()
  fireEvent.click(await screen.findByRole('button', { name: 'Intră în club' }))
  await waitFor(() => expect(screen.getByTestId('where')).toHaveTextContent('/coach/profile'))
  expect(join).toHaveBeenCalledWith('ABCD-2345')
})

test('a join error stays on the page with the server message', async () => {
  signedIn('COACH')
  join.mockResolvedValue({ error: { message: 'Codul de invitație a expirat. Cere unul nou clubului.' } })
  renderPage()
  fireEvent.click(await screen.findByRole('button', { name: 'Intră în club' }))
  expect(await screen.findByRole('alert')).toHaveTextContent('Codul de invitație a expirat.')
  expect(screen.getByRole('button', { name: 'Intră în club' })).toBeEnabled()
})

test('a signed-in parent continues to the coach activation with the code', async () => {
  signedIn('PARENT')
  renderPage()
  fireEvent.click(await screen.findByRole('button', { name: 'Continuă ca antrenor' }))
  await waitFor(() => expect(screen.getByTestId('where')).toHaveTextContent('/register-coach'))
  expect(saveDraft).toHaveBeenCalledWith('ABCD-2345')
})

test.each(['CLUB', 'ADMIN'] as const)('a %s account cannot use the invitation', async (role) => {
  signedIn(role)
  renderPage()
  expect(await screen.findByRole('alert')).toHaveTextContent('nu poate deveni cont de antrenor')
  expect(screen.queryByRole('button')).not.toBeInTheDocument()
})

test.each([
  ['expired', 'Invitația a expirat', 'Cere clubului Triatlon Team Timișoara o invitație nouă.'],
  ['used', 'Invitația a fost deja folosită', 'Cere clubului Triatlon Team Timișoara o invitație nouă.'],
] as const)('a %s code explains what to do', async (status, title, text) => {
  preview.mockResolvedValue({ status, clubName: 'Triatlon Team Timișoara' })
  renderPage()
  expect(await screen.findByRole('heading', { name: title })).toBeInTheDocument()
  expect(screen.getByText(text)).toBeInTheDocument()
  expect(screen.queryByRole('button')).not.toBeInTheDocument()
})

test('an unknown code shows no club', async () => {
  preview.mockResolvedValue({ status: 'invalid', clubName: null })
  renderPage()
  expect(await screen.findByRole('heading', { name: 'Invitația nu este validă' })).toBeInTheDocument()
})

test('a malformed code is rejected without asking the server', () => {
  renderPage('/invitatie/AB')
  expect(screen.getByRole('heading', { name: 'Invitația nu este validă' })).toBeInTheDocument()
  expect(preview).not.toHaveBeenCalled()
})

test('when the preview is unavailable the invitation still works without the club name', async () => {
  preview.mockRejectedValue(new Error('Could not find the function'))
  renderPage()
  expect(
    await screen.findByText('Un club te invită să te înscrii în Motion România ca antrenor.'),
  ).toBeInTheDocument()
  expect(
    await screen.findByRole('button', { name: 'Creează cont de antrenor' }, { timeout: 3000 }),
  ).toBeEnabled()
  expect(screen.getByRole('status')).toHaveTextContent('Nu am putut verifica acum invitația.')
})

test('a failed draft save keeps the visitor on the page', async () => {
  saveDraft.mockRejectedValue(new Error('storage'))
  renderPage()
  fireEvent.click(await screen.findByRole('button', { name: 'Creează cont de antrenor' }))
  expect(await screen.findByRole('alert')).toHaveTextContent('Nu am putut pregăti invitația.')
})

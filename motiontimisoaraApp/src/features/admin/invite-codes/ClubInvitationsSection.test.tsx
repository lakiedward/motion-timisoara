import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { MemoryRouter } from 'react-router-dom'
import { beforeEach, expect, test, vi } from 'vitest'

import ClubInvitationsSection from './ClubInvitationsSection'
import { invitationTimeLabel } from './club-invitation-time'
import {
  getAdminClubInvitations,
  revokeClubInvitation,
  type AdminClubInvitation,
} from '@/api/invite-codes/admin-club-invitations'

vi.mock('@/api/invite-codes/admin-club-invitations', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/api/invite-codes/admin-club-invitations')>()),
  getAdminClubInvitations: vi.fn(),
  revokeClubInvitation: vi.fn(),
}))
const toasts = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }))
vi.mock('sonner', () => ({ toast: toasts }))

const load = vi.mocked(getAdminClubInvitations)
const revoke = vi.mocked(revokeClubInvitation)

function invitation(overrides: Partial<AdminClubInvitation> = {}): AdminClubInvitation {
  return {
    id: 'code-1',
    code: 'ABCD-EFGH',
    clubId: 'club-1',
    clubName: 'Club Test',
    createdByName: 'Club Doi',
    createdAt: '2026-12-15T10:00:00Z',
    maxUses: 1,
    currentUses: 0,
    expiresAt: '2026-12-29T10:00:00Z',
    status: 'active',
    revokedAt: null,
    ...overrides,
  }
}

function renderSection() {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  })
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter>
        <ClubInvitationsSection />
      </MemoryRouter>
    </QueryClientProvider>,
  )
}

beforeEach(() => {
  load.mockReset()
  revoke.mockReset()
  toasts.success.mockReset()
  toasts.error.mockReset()
})

test('lists active club codes with club, uses, expiry and a link to the club', async () => {
  load.mockResolvedValue([invitation(), invitation({ id: 'code-2', code: 'WXYZ-2345', clubName: 'Alt Club', currentUses: 1, maxUses: 3 })])
  renderSection()
  const list = await screen.findByRole('list', { name: 'Coduri de club' })
  expect(within(list).getAllByRole('listitem')).toHaveLength(2)
  expect(screen.getByText('ABCD-EFGH')).toBeInTheDocument()
  expect(screen.getByText('1/3')).toBeInTheDocument()
  expect(screen.getByRole('link', { name: 'Club Test' })).toHaveAttribute('href', '/admin/clubs/club-1/edit')
  expect(load).toHaveBeenCalledWith(false)
})

test('the search narrows by code or club', async () => {
  load.mockResolvedValue([invitation(), invitation({ id: 'code-2', code: 'WXYZ-2345', clubName: 'Alt Club' })])
  renderSection()
  await screen.findByText('ABCD-EFGH')
  await userEvent.type(screen.getByRole('searchbox', { name: /Caută codurile de club/ }), 'alt')
  expect(screen.queryByText('ABCD-EFGH')).not.toBeInTheDocument()
  expect(screen.getByText('WXYZ-2345')).toBeInTheDocument()
})

test('revoking asks first, then cancels the code and reloads the list', async () => {
  load.mockResolvedValue([invitation()])
  revoke.mockResolvedValue(true)
  renderSection()
  await userEvent.click(await screen.findByRole('button', { name: 'Anulează codul ABCD-EFGH al clubului Club Test' }))
  expect(revoke).not.toHaveBeenCalled()
  expect(screen.getByRole('button', { name: 'Renunță' })).toBeInTheDocument()
  await userEvent.click(screen.getByRole('button', { name: 'Anulează codul' }))
  await waitFor(() => expect(revoke).toHaveBeenCalledWith('code-1'))
  expect(toasts.success).toHaveBeenCalledWith('Codul ABCD-EFGH a fost anulat.')
  await waitFor(() => expect(load).toHaveBeenCalledTimes(2))
  expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument()
})

test('the dialog keeps naming the code it was opened for, also when it is reopened', async () => {
  load.mockResolvedValue([invitation(), invitation({ id: 'code-2', code: 'WXYZ-2345', clubName: 'Alt Club' })])
  renderSection()
  await userEvent.click(await screen.findByRole('button', { name: /Anulează codul ABCD-EFGH/ }))
  expect(screen.getByRole('alertdialog', { name: 'Anulezi codul ABCD-EFGH?' })).toBeInTheDocument()
  await userEvent.click(screen.getByRole('button', { name: 'Renunță' }))
  await waitFor(() => expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument())
  await userEvent.click(screen.getByRole('button', { name: /Anulează codul WXYZ-2345/ }))
  expect(screen.getByRole('alertdialog', { name: 'Anulezi codul WXYZ-2345?' })).toBeInTheDocument()
  expect(revoke).not.toHaveBeenCalled()
})

test('a code that ran out meanwhile is reported, and errors are shown', async () => {
  load.mockResolvedValue([invitation()])
  revoke.mockResolvedValueOnce(false).mockRejectedValueOnce(new Error('Nu am putut anula codul.'))
  renderSection()
  await userEvent.click(await screen.findByRole('button', { name: /Anulează codul ABCD-EFGH/ }))
  await userEvent.click(screen.getByRole('button', { name: 'Anulează codul' }))
  await waitFor(() => expect(toasts.success).toHaveBeenCalledWith('Codul nu mai era activ.'))
  await userEvent.click(await screen.findByRole('button', { name: /Anulează codul ABCD-EFGH/ }))
  await userEvent.click(screen.getByRole('button', { name: 'Anulează codul' }))
  await waitFor(() => expect(toasts.error).toHaveBeenCalledWith('Nu am putut anula codul.'))
})

test('inactive codes show their state without a cancel button', async () => {
  load.mockResolvedValue([
    invitation({ status: 'revoked', revokedAt: '2026-12-15T12:00:00Z' }),
    invitation({ id: 'code-2', code: 'USED-1234', status: 'used', currentUses: 1 }),
  ])
  renderSection()
  expect(await screen.findByText('Anulat')).toBeInTheDocument()
  expect(screen.getByText('Folosit')).toBeInTheDocument()
  expect(screen.getByText(/^Anulat \d/)).toBeInTheDocument()
  expect(screen.getByText(/^Expiră |^A expirat /)).toBeInTheDocument()
  expect(screen.queryByRole('button', { name: /Anulează codul/ })).not.toBeInTheDocument()
})

test('the time line is a short date that says expires, expired, revoked or never', () => {
  const now = Date.parse('2026-12-20T00:00:00Z')
  expect(invitationTimeLabel(invitation(), now)).toMatch(/^Expiră 29 dec\.? 2026/)
  expect(invitationTimeLabel(invitation({ expiresAt: '2026-12-16T10:00:00Z' }), now)).toMatch(/^A expirat 16 dec/)
  expect(invitationTimeLabel(invitation({ status: 'revoked', revokedAt: '2026-12-15T12:00:00Z' }), now)).toMatch(/^Anulat 15 dec/)
  expect(invitationTimeLabel(invitation({ expiresAt: null }), now)).toBe('Fără expirare')
})

test('empty and error states', async () => {
  load.mockResolvedValueOnce([])
  const { unmount } = renderSection()
  expect(await screen.findByText('Niciun cod de club activ.')).toBeInTheDocument()
  unmount()
  load.mockRejectedValueOnce(new Error('x')).mockResolvedValueOnce([])
  renderSection()
  expect(await screen.findByText('Nu am putut încărca codurile cluburilor.')).toBeInTheDocument()
  await userEvent.click(screen.getByRole('button', { name: 'Reîncearcă' }))
  await waitFor(() => expect(load).toHaveBeenCalledTimes(3))
})

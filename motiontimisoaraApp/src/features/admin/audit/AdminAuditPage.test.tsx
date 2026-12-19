import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { MemoryRouter } from 'react-router-dom'
import { beforeEach, expect, test, vi } from 'vitest'

import AdminAuditPage from './AdminAuditPage'
import { actionLabel, entityLink } from './audit-labels'
import { ADMIN_AUDIT_PAGE_SIZE, getAdminAuditLog, type AdminAuditEntry } from '@/api/audit/admin-audit'

vi.mock('@/api/audit/admin-audit', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/api/audit/admin-audit')>()),
  getAdminAuditLog: vi.fn(),
}))

const load = vi.mocked(getAdminAuditLog)

function entry(overrides: Partial<AdminAuditEntry> = {}): AdminAuditEntry {
  return {
    id: 'log-1',
    createdAt: '2026-12-15T10:00:00Z',
    actorId: 'admin-1',
    actorName: 'Admin Unu',
    action: 'club.approve',
    entityType: 'clubs',
    entityId: 'club-1',
    columns: [],
    source: 'admin',
    ...overrides,
  }
}

function renderPage() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter>
        <AdminAuditPage />
      </MemoryRouter>
    </QueryClientProvider>,
  )
}

beforeEach(() => load.mockReset())

test('labels named actions and generic table writes', () => {
  expect(actionLabel(entry())).toBe('Club aprobat')
  expect(actionLabel(entry({ action: 'user.disable', entityType: 'profiles' }))).toBe('Cont dezactivat')
  expect(actionLabel(entry({ action: 'courses.update', entityType: 'courses' }))).toBe('Curs modificat')
  expect(actionLabel(entry({ action: 'sports.delete', entityType: 'sports' }))).toBe('Sport șters')
  expect(actionLabel(entry({ action: 'locations.update', entityType: 'locations' }))).toBe('Locație modificată')
  expect(actionLabel(entry({ action: 'locations.insert', entityType: 'locations' }))).toBe('Locație adăugată')
  expect(actionLabel(entry({ action: 'activities.delete', entityType: 'activities' }))).toBe('Activitate ștearsă')
  expect(actionLabel(entry({ action: 'camps.update', entityType: 'camps' }))).toBe('Tabără modificată')
  expect(actionLabel(entry({ action: 'coach_profiles.insert', entityType: 'coach_profiles' }))).toBe('Fișă antrenor adăugată')
  expect(actionLabel(entry({ action: 'competitions.insert', entityType: 'competitions' }))).toBe('Concurs adăugat')
  expect(actionLabel(entry({ action: 'feedback_answer.hide', entityType: 'feedback_answers' }))).toBe('Părere ascunsă')
  expect(actionLabel(entry({ action: 'feedback_answer.unhide', entityType: 'feedback_answers' }))).toBe('Părere afișată din nou')
  expect(actionLabel(entry({ action: 'feedback_answer.delete', entityType: 'feedback_answers' }))).toBe('Părere ștearsă')
  expect(entityLink(entry({ action: 'feedback_answer.hide', entityType: 'feedback_answers' }))).toBeNull()
  expect(entityLink(entry())).toBe('/admin/clubs/club-1/edit')
  expect(entityLink(entry({ action: 'courses.delete', entityType: 'courses' }))).toBeNull()
  expect(entityLink(entry({ action: 'sports.update', entityType: 'sports' }))).toBeNull()
})

test('shows each action with time, admin, type, changed fields and a link', async () => {
  load.mockResolvedValue([
    entry(),
    entry({
      id: 'log-2',
      action: 'profiles.update',
      entityType: 'profiles',
      entityId: 'user-3',
      columns: ['name', 'phone'],
      actorName: null,
    }),
  ])
  renderPage()
  expect(await screen.findByText('Club aprobat')).toBeInTheDocument()
  expect(screen.getByText('Utilizator modificat')).toBeInTheDocument()
  expect(screen.getByText('Câmpuri: nume, telefon')).toBeInTheDocument()
  expect(screen.getByText(/Administrator șters/)).toBeInTheDocument()
  expect(screen.getByRole('link', { name: 'Deschide: Club aprobat' })).toHaveAttribute(
    'href',
    '/admin/clubs/club-1/edit',
  )
  expect(screen.queryByRole('button', { name: 'Mai vechi' })).not.toBeInTheDocument()
})

test('marks the owner request for a new club review', async () => {
  load.mockResolvedValue([
    entry({ id: 'log-3', action: 'club.resubmit', actorName: 'Club Doi', source: 'owner' }),
    entry({ id: 'log-4', action: 'club.resubmit', actorName: null, source: 'owner' }),
    entry({ id: 'log-5', action: 'club.reject' }),
  ])
  renderPage()
  expect(await screen.findAllByText('Club retrimis la verificare')).toHaveLength(2)
  expect(screen.getAllByText('Cerut de proprietar')).toHaveLength(2)
  expect(screen.getByText(/Club Doi/)).toBeInTheDocument()
  expect(screen.getByText(/Cont șters/)).toBeInTheDocument()
  expect(screen.queryByText(/Administrator șters/)).not.toBeInTheDocument()
  expect(screen.getAllByRole('link', { name: 'Deschide: Club retrimis la verificare' })[0]).toHaveAttribute(
    'href',
    '/admin/clubs/club-1/edit',
  )
})

test('shows admin refunds with their kind, amount and method', async () => {
  load.mockResolvedValue([
    entry({
      id: 'log-r1',
      action: 'payment.refund',
      entityType: 'payments',
      entityId: 'pay-1',
      refund: { amount: 20000, currency: 'RON', method: 'CARD', kind: 'partial' },
    }),
    entry({
      id: 'log-r2',
      action: 'payment.refund',
      entityType: 'subscription_invoices',
      entityId: 'inv-1',
      refund: { amount: 34900, currency: 'RON', method: 'CASH', kind: 'total' },
    }),
    entry({
      id: 'log-r3',
      action: 'payment.refund_fail',
      entityType: 'payments',
      entityId: 'pay-1',
      refund: { amount: 25000, currency: 'RON', method: 'CARD', kind: 'failed' },
    }),
  ])
  renderPage()
  expect(await screen.findByText('Rambursare parțială')).toBeInTheDocument()
  expect(screen.getByText('Rambursare totală')).toBeInTheDocument()
  expect(screen.getByText('Sumă: 200,00 lei · card')).toBeInTheDocument()
  expect(screen.getByText('Sumă: 349,00 lei · cash')).toBeInTheDocument()
  expect(screen.getByText('Rambursare eșuată în Stripe')).toBeInTheDocument()
  expect(screen.getByText('Sumă: 250,00 lei · card')).toBeInTheDocument()
  expect(screen.getAllByText(/Plată$/)).toHaveLength(2)
  expect(screen.getByText(/Factură abonament$/)).toBeInTheDocument()
  expect(screen.queryByRole('link', { name: /Rambursare/ })).not.toBeInTheDocument()
  expect(actionLabel(entry({ action: 'payment.refund', entityType: 'payments' }))).toBe('Rambursare')
})

test('a row whose only change is hidden shows no empty field line', async () => {
  load.mockResolvedValue([entry({ action: 'locations.update', entityType: 'locations', columns: ['fts'] })])
  renderPage()
  expect(await screen.findByText('Locație modificată')).toBeInTheDocument()
  expect(screen.queryByText(/Câmpuri:/)).not.toBeInTheDocument()
})

test('loads older entries with the last row as cursor', async () => {
  const page = Array.from({ length: ADMIN_AUDIT_PAGE_SIZE }, (_, i) =>
    entry({ id: `log-${i}`, createdAt: `2026-12-15T10:${String(59 - i).padStart(2, '0')}:00Z` }),
  )
  load.mockResolvedValueOnce(page).mockResolvedValueOnce([entry({ id: 'old', action: 'user.enable' })])
  renderPage()
  await userEvent.click(await screen.findByRole('button', { name: 'Mai vechi' }))
  expect(await screen.findByText('Cont activat')).toBeInTheDocument()
  expect(load).toHaveBeenLastCalledWith({
    before: { createdAt: page[page.length - 1].createdAt, id: page[page.length - 1].id },
    entityType: null,
  })
})

test('shows empty and error states', async () => {
  load.mockResolvedValueOnce([])
  const { unmount } = renderPage()
  expect(await screen.findByText('Nicio acțiune înregistrată.')).toBeInTheDocument()
  unmount()
  load.mockRejectedValueOnce(new Error('Nu am putut încărca jurnalul.')).mockResolvedValueOnce([])
  renderPage()
  expect(await screen.findByText('Nu am putut încărca jurnalul.')).toBeInTheDocument()
  await userEvent.click(screen.getByRole('button', { name: 'Reîncearcă' }))
  await waitFor(() => expect(load).toHaveBeenCalledTimes(3))
})

test('shows only the confirmed installment amount for both camp payment steps', async () => {
  load.mockResolvedValue([
    entry({
      id: 'log-d', action: 'payment.deposit', entityType: 'payments', entityId: 'pay-1',
      installment: { amount: 12550, currency: 'RON', method: 'CASH' },
    }),
    entry({
      id: 'log-b', action: 'payment.balance', entityType: 'payments', entityId: 'pay-1',
      installment: { amount: 37450, currency: 'RON', method: 'CASH' },
    }),
  ])
  renderPage()
  expect(await screen.findByText('Avans confirmat')).toBeInTheDocument()
  expect(screen.getByText('Sold confirmat')).toBeInTheDocument()
  expect(screen.getByText('Sumă: 125,50 lei · cash')).toBeInTheDocument()
  expect(screen.getByText('Sumă: 374,50 lei · cash')).toBeInTheDocument()
  expect(screen.queryByText(/Rambursare/)).toBeNull()
})

test('shows camp deposit field names without guessing historical amounts', async () => {
  load.mockResolvedValue([
    entry({
      action: 'camps.update',
      entityType: 'camps',
      columns: ['deposit_mode', 'deposit_value'],
    }),
  ])
  renderPage()
  expect(await screen.findByText('Câmpuri: Tip avans, Valoare avans')).toBeInTheDocument()
  expect(screen.queryByText(/deposit_mode|deposit_value/)).toBeNull()
})

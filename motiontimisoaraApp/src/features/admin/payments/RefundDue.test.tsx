import { beforeEach, expect, test, vi } from 'vitest'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'

import AdminPaymentsPage from './AdminPaymentsPage'
import { getAdminPayments, refundPayment, type AdminRefund } from '@/api/payments/admin-payments'
import { getCampCancellations } from '@/api/payments/camp-cancellations'
import { getRefundsDue } from '@/api/payments/refund-due'
import { adminPayment } from '@/test/admin-payment-fixture'
import { markRefundsDue, statusLabel } from './payment-history'

vi.mock('@/api/payments/admin-payments', () => ({
  ADMIN_PAYMENTS_QUERY_KEY: ['admin-payments'],
  getAdminPayments: vi.fn(),
  refundPayment: vi.fn(),
}))
vi.mock('@/api/payments/refund-due', () => ({ getRefundsDue: vi.fn() }))
vi.mock('@/api/payments/camp-cancellations', () => ({
  CAMP_CANCELLATIONS_QUERY_KEY: ['camp-cancellations'],
  getCampCancellations: vi.fn(),
}))
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }))

const late = adminPayment({ payer_name: 'Cont șters', enrollment_status: 'CANCELLED' })
const DUE = [{ ...late, refund_due: true }]

function renderPage() {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  render(
    <QueryClientProvider client={queryClient}>
      <AdminPaymentsPage />
    </QueryClientProvider>,
  )
  return userEvent.setup()
}

beforeEach(() => {
  vi.resetAllMocks()
  vi.mocked(getAdminPayments).mockResolvedValue([late, adminPayment({ id: 'p2' })])
  vi.mocked(getRefundsDue).mockResolvedValue(DUE)
  vi.mocked(getCampCancellations).mockResolvedValue([])
})

test('eticheta urmează banii rămași de dat înapoi', () => {
  const refund = (status: AdminRefund['status'], amount = 48000): AdminRefund => ({
    id: 'r1',
    amount,
    status,
    reason: 'Cont șters',
    origin: 'ADMIN',
    admin_name: null,
    failure_reason: null,
    cancel_enrollment: false,
    created_at: '2026-11-05T08:00:00Z',
  })
  const label = (overrides: Parameters<typeof adminPayment>[0]) =>
    statusLabel(markRefundsDue([adminPayment({ ...late, ...overrides })], DUE)[0])
  expect(label({})).toBe('De rambursat')
  expect(label({ refunds: [refund('failed')] })).toBe('De rambursat')
  expect(
    label({ status: 'PARTIAL', amount_refunded: 8000, refunds: [refund('succeeded', 8000)] }),
  ).toBe('De rambursat')
  expect(label({ refunds: [refund('pending')] })).toBe('Rambursare în curs')
  expect(label({ status: 'REFUNDED', amount_refunded: 48000 })).toBe('Rambursată')
  expect(label({ status: 'SUCCEEDED', amount_refunded: 48000 })).toBe('Rambursată')
  expect(label({ source: 'SUBSCRIPTION_INVOICE' })).toBe('Plătită')
})

test('anunțul arată plățile de rambursat din orice perioadă, iar rambursarea se face din detaliu', async () => {
  vi.mocked(refundPayment).mockResolvedValue({ refundId: 'r1', status: 'succeeded' })
  vi.mocked(getRefundsDue).mockResolvedValueOnce(DUE).mockResolvedValue([])
  vi.mocked(getAdminPayments).mockResolvedValue([adminPayment({ id: 'p2' })])
  const user = renderPage()
  const notice = await screen.findByRole('region', { name: 'Plăți de rambursat' })
  expect(notice).toHaveTextContent('1 plată așteaptă rambursarea')
  await user.click(within(notice).getByRole('button', { name: 'Arată' }))
  expect(screen.queryByRole('button', { name: 'Luna asta' })).toBeNull()
  await user.click(await screen.findByRole('button', { name: /Detalii plată Cont șters/ }))
  expect(screen.queryByRole('button', { name: /Detalii plată Andreea/ })).toBeNull()
  const sheet = await screen.findByRole('dialog')
  expect(within(sheet).getByText('De rambursat')).toBeInTheDocument()
  expect(within(sheet).getByText(/Banii au ajuns după ce înscrierea a fost anulată/)).toBeVisible()
  await user.click(within(sheet).getByRole('button', { name: 'Rambursează' }))
  expect(within(sheet).queryByRole('checkbox')).toBeNull()
  await user.type(within(sheet).getByLabelText(/^Motiv/), 'Înscriere anulată')
  await user.click(within(sheet).getByRole('button', { name: 'Rambursează 480,00 lei' }))
  await user.click(await screen.findByRole('button', { name: 'Da, rambursează' }))
  await waitFor(() => expect(getRefundsDue).toHaveBeenCalledTimes(2))
  expect(await screen.findByText('Nu mai sunt plăți de rambursat.')).toBeInTheDocument()
  await user.click(screen.getByRole('button', { name: 'Toate plățile' }))
  expect(screen.getByRole('button', { name: 'Luna asta' })).toBeInTheDocument()
  expect(vi.mocked(refundPayment).mock.calls[0][0]).toMatchObject({ id: 'p1', amount: 48000 })
})

test('plățile de rambursat încep cu cea mai veche', async () => {
  vi.mocked(getRefundsDue).mockResolvedValue([
    { ...DUE[0], id: 'vechi', payer_name: 'Plată Veche', paid_at: '2025-10-01T10:00:00Z' },
    { ...DUE[0], id: 'nou', payer_name: 'Plată Nouă', paid_at: '2026-11-01T10:00:00Z' },
  ])
  const user = renderPage()
  await user.click(await screen.findByRole('button', { name: 'Arată' }))
  const rows = await screen.findAllByRole('button', { name: /^Detalii plată/ })
  expect(rows[0]).toHaveAccessibleName(/Plată Veche/)
  expect(rows[1]).toHaveAccessibleName(/Plată Nouă/)
})

test('fără plăți de rambursat nu apare niciun anunț', async () => {
  vi.mocked(getRefundsDue).mockResolvedValue([])
  renderPage()
  expect(await screen.findByText('Cont șters')).toBeInTheDocument()
  expect(screen.queryByRole('region', { name: 'Plăți de rambursat' })).toBeNull()
})

test('dacă verificarea eșuează, plățile rămân vizibile și se poate reîncerca', async () => {
  vi.mocked(getRefundsDue).mockRejectedValueOnce(new Error('down'))
  const user = renderPage()
  expect(await screen.findByText('Cont șters')).toBeInTheDocument()
  const notice = await screen.findByRole('region', { name: 'Plăți de rambursat' })
  await user.click(within(notice).getByRole('button', { name: 'Încearcă din nou' }))
  expect(await screen.findByText(/1 plată așteaptă rambursarea/)).toBeInTheDocument()
})

import { vi } from 'vitest'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'

import AdminPaymentsPage from './AdminPaymentsPage'
import { getAdminPayments, refundPayment, type AdminPayment } from '@/api/payments/admin-payments'
import {
  cancelCampEnrollment,
  confirmCampRefund,
  getCampCancellations,
  getPaymentEnrollmentId,
  type CampCancellation,
} from '@/api/payments/camp-cancellations'
import { adminPayment } from '@/test/admin-payment-fixture'
import { returnState } from './camp-returns'
import { refundableAmount, statusLabel } from './payment-history'

vi.mock('@/api/payments/admin-payments', () => ({
  ADMIN_PAYMENTS_QUERY_KEY: ['admin-payments'],
  getAdminPayments: vi.fn(),
  refundPayment: vi.fn(),
}))
vi.mock('@/api/payments/cash-payments', () => ({
  CASH_PAYMENTS_QUERY_KEY: ['cash-payments'],
  confirmCashPayment: vi.fn(),
}))
vi.mock('@/api/payments/camp-cancellations', () => ({
  CAMP_CANCELLATIONS_QUERY_KEY: ['camp-cancellations'],
  getCampCancellations: vi.fn(),
  getPaymentEnrollmentId: vi.fn(),
  cancelCampEnrollment: vi.fn(),
  confirmCampRefund: vi.fn(),
}))
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn(), info: vi.fn() } }))

const REFUND = {
  id: 'r1',
  amount: 10000,
  status: 'pending' as const,
  reason: 'Vreme rea',
  origin: 'ORGANIZER' as const,
  admin_name: 'Club Delfinii',
  failure_reason: null,
  cancel_enrollment: true,
  created_at: '2026-11-05T08:00:00Z',
}

const deposit = (overrides: Partial<AdminPayment> = {}) =>
  adminPayment({
    kind: 'CAMP',
    offer_title: 'Tabăra de iarnă',
    method: 'CASH',
    gateway_ref: null,
    status: 'PENDING',
    paid_at: null,
    enrollment_status: 'PENDING',
    deposit_amount: 10000,
    deposit_paid_at: '2026-11-04T10:00:00Z',
    collected_amount: 10000,
    balance_amount: 38000,
    ...overrides,
  })

const cancellation = (overrides: Partial<CampCancellation> = {}): CampCancellation => ({
  enrollmentId: 'e1',
  paymentId: 'p1',
  campId: 'c1',
  campTitle: 'Tabăra de iarnă',
  participantName: 'Matei',
  cancelledBy: 'PARTICIPANT',
  reason: 'Nu mai putem veni',
  cancelledAt: '2026-11-05T08:00:00Z',
  organizerCancelledAt: null,
  currency: 'RON',
  collected: 10000,
  returned: 0,
  owedRefundId: null,
  owed: 0,
  undecided: 10000,
  terms: ['Se reține 20% la retragere.'],
  history: [
    {
      event: 'cancelled',
      at: '2026-11-05T08:00:00Z',
      role: 'PARTICIPANT',
      name: 'Andreea Popescu',
      reason: 'Nu mai putem veni',
      refundId: null,
      amount: null,
      status: null,
    },
  ],
  ...overrides,
})

const owed = (overrides: Partial<CampCancellation> = {}) =>
  cancellation({
    cancelledBy: 'ORGANIZER',
    owedRefundId: 'r1',
    owed: 10000,
    undecided: 0,
    ...overrides,
  })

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
  vi.mocked(getAdminPayments).mockResolvedValue([])
  vi.mocked(getCampCancellations).mockResolvedValue([])
})

test('stările și suma rambursabilă urmează avansul încasat, nu prețul întreg', () => {
  const cancelled = { enrollment_status: 'CANCELLED', balance_amount: 0 }
  const succeeded = { ...REFUND, status: 'succeeded' as const }
  const cases: [AdminPayment, string, number][] = [
    [deposit(), 'Sold de încasat', 0],
    [deposit(cancelled), 'De decis suma', 10000],
    [deposit({ ...cancelled, refunds: [REFUND] }), 'De restituit', 0],
    [
      deposit({
        ...cancelled,
        amount_refunded: 4000,
        collected_amount: 6000,
        refunds: [{ ...succeeded, amount: 4000 }],
      }),
      'Rambursată parțial',
      6000,
    ],
    [
      deposit({
        ...cancelled,
        amount_refunded: 10000,
        collected_amount: 0,
        refunds: [succeeded],
      }),
      'Rambursată',
      0,
    ],
    [deposit({ ...cancelled, deposit_paid_at: null, collected_amount: 0 }), 'Înscriere anulată', 0],
  ]
  for (const [payment, label, left] of cases) {
    expect(statusLabel(payment)).toBe(label)
    expect(refundableAmount(payment)).toBe(left)
  }
})

test('o restituire dinaintea anulării nu ține loc de decizie', () => {
  const refund = {
    event: 'refund' as const,
    role: 'ADMIN' as const,
    name: 'Admin',
    reason: 'Ajustare',
    refundId: 'r0',
    amount: 2000,
    status: 'succeeded',
  }
  const before = { ...refund, at: '2026-11-04T09:00:00Z' }
  const after = { ...refund, at: '2026-11-06T09:00:00Z' }
  expect(returnState(cancellation({ undecided: 8000, history: [before] }))).toBe('decide')
  expect(returnState(cancellation({ undecided: 8000, history: [after] }))).toBe('settled')
  expect(returnState(owed())).toBe('owed')
})

test.each([
  ['Participantul', 'PARTICIPANT', /stabilești tu cât se restituie/],
  ['Organizatorul', 'ORGANIZER', /100,00 lei, trece la „De restituit”/],
])('anularea cere cine s-a retras și motivul (%s)', async (label, withdrawnBy, effect) => {
  vi.mocked(getAdminPayments).mockResolvedValue([deposit()])
  vi.mocked(getPaymentEnrollmentId).mockResolvedValue('e1')
  vi.mocked(cancelCampEnrollment).mockResolvedValue({ changed: true, owed: 0, undecided: 10000 })
  const user = renderPage()
  await user.click(await screen.findByRole('button', { name: /Detalii plată Andreea Popescu/ }))
  const sheet = await screen.findByRole('dialog')
  expect(within(sheet).queryByRole('button', { name: 'Rambursează' })).toBeNull()
  await user.click(within(sheet).getByRole('button', { name: 'Anulează înscrierea' }))
  await user.click(within(sheet).getByRole('button', { name: 'Anulează înscrierea' }))
  expect(within(sheet).getByText('Alege cine s-a retras.')).toBeInTheDocument()
  expect(within(sheet).getByText('Scrie motivul (minim 3 caractere).')).toBeInTheDocument()
  expect(within(sheet).getByText('Nu scrie nume sau date medicale.')).toBeInTheDocument()

  await user.click(within(sheet).getByRole('button', { name: label }))
  expect(within(sheet).getByText(effect)).toBeInTheDocument()
  await user.type(within(sheet).getByLabelText('Motivul anulării'), '  Renunțare  ')
  await user.click(within(sheet).getByRole('button', { name: 'Anulează înscrierea' }))
  expect(cancelCampEnrollment).not.toHaveBeenCalled()
  await user.click(await screen.findByRole('button', { name: 'Da, anulează înscrierea' }))
  await waitFor(() =>
    expect(cancelCampEnrollment).toHaveBeenCalledWith({
      enrollmentId: 'e1',
      reason: 'Renunțare',
      withdrawnBy,
    }),
  )
  expect(getPaymentEnrollmentId).toHaveBeenCalledWith('p1')
})

test('anularea nu apare la plățile fără avans sau deja anulate', async () => {
  vi.mocked(getAdminPayments).mockResolvedValue([
    adminPayment({ payer_name: 'Fără Avans' }),
    deposit({ id: 'p2', payer_name: 'Deja Anulat', enrollment_status: 'CANCELLED' }),
  ])
  const user = renderPage()
  for (const name of ['Fără Avans', 'Deja Anulat']) {
    await user.click(
      await screen.findByRole('button', { name: new RegExp(`Detalii plată ${name}`) }),
    )
    const sheet = await screen.findByRole('dialog')
    expect(within(sheet).queryByRole('button', { name: 'Anulează înscrierea' })).toBeNull()
    await user.keyboard('{Escape}')
  }
})

test('o tabără plătită integral se rambursează fără bifa de anulare', async () => {
  vi.mocked(getAdminPayments).mockResolvedValue([
    deposit({ status: 'SUCCEEDED', enrollment_status: 'ACTIVE', collected_amount: 48000 }),
  ])
  const user = renderPage()
  await user.click(await screen.findByRole('button', { name: /Detalii plată Andreea Popescu/ }))
  const sheet = await screen.findByRole('dialog')
  await user.click(within(sheet).getByRole('button', { name: 'Rambursează' }))
  expect(within(sheet).getByRole('button', { name: 'Tot (480,00 lei)' })).toBeInTheDocument()
  expect(within(sheet).queryByRole('checkbox')).toBeNull()
})

test('„De restituit” arată toate perioadele și doar ce e de rezolvat', async () => {
  vi.mocked(getCampCancellations).mockResolvedValue([
    owed(),
    cancellation({ enrollmentId: 'e2', paymentId: 'p2', participantName: 'Ioana' }),
    cancellation({ enrollmentId: 'e3', participantName: 'Dan', returned: 10000, undecided: 0 }),
  ])
  const user = renderPage()
  await user.click(await screen.findByRole('button', { name: 'De restituit 2' }))
  const list = screen.getByRole('list', { name: 'Înscrieri cu bani de restituit' })
  expect(within(list).getAllByRole('listitem')).toHaveLength(2)
  expect(within(list).getByText('A anulat organizatorul', { exact: false })).toBeInTheDocument()
  expect(within(list).queryByText('Dan')).toBeNull()
  await user.type(screen.getByRole('searchbox'), 'ioana')
  expect(within(list).getAllByRole('listitem')).toHaveLength(1)
})

test('confirmă banii dați înapoi abia după întrebare', async () => {
  vi.mocked(getCampCancellations).mockResolvedValue([owed()])
  vi.mocked(confirmCampRefund).mockResolvedValue(true)
  const user = renderPage()
  await user.click(await screen.findByRole('button', { name: 'De restituit 1' }))
  await user.click(screen.getByRole('button', { name: /^Matei/ }))
  const sheet = await screen.findByRole('dialog')
  expect(within(sheet).queryByRole('heading', { name: 'Rambursează' })).toBeNull()
  await user.click(within(sheet).getByRole('button', { name: 'Confirmă restituirea: 100,00 lei' }))
  expect(confirmCampRefund).not.toHaveBeenCalled()
  await user.click(await screen.findByRole('button', { name: 'Da, banii au fost dați' }))
  await waitFor(() => expect(confirmCampRefund).toHaveBeenCalledWith('r1'))
})

test('decizia pornește de la condițiile acceptate și rambursează o parte', async () => {
  vi.mocked(getCampCancellations).mockResolvedValue([cancellation()])
  vi.mocked(refundPayment).mockResolvedValue({ refundId: 'r2', status: 'succeeded' })
  const user = renderPage()
  await user.click(await screen.findByRole('button', { name: 'De restituit 1' }))
  await user.click(screen.getByRole('button', { name: /^Matei/ }))
  const sheet = await screen.findByRole('dialog')
  expect(within(sheet).getByText('Se reține 20% la retragere.')).toBeInTheDocument()
  expect(within(sheet).getByText(/Andreea Popescu \(participant\)/)).toBeInTheDocument()
  await user.click(within(sheet).getByRole('button', { name: 'Parțial' }))
  await user.type(within(sheet).getByLabelText('Sumă (lei)'), '80')
  await user.type(within(sheet).getByLabelText('Motiv (apare în istoric)'), 'Conform condițiilor')
  await user.click(within(sheet).getByRole('button', { name: 'Rambursează 80,00 lei' }))
  await user.click(await screen.findByRole('button', { name: 'Da, rambursează' }))
  await waitFor(() =>
    expect(refundPayment).toHaveBeenCalledWith(
      {
        source: 'PAYMENT',
        id: 'p1',
        amount: 8000,
        reason: 'Conform condițiilor',
        cancelEnrollment: false,
      },
      expect.anything(),
    ),
  )
})

test('fără condiții salvate, spune că suma reținută trebuie justificată', async () => {
  vi.mocked(getCampCancellations).mockResolvedValue([
    cancellation({ terms: [], organizerCancelledAt: '2026-11-06T08:00:00Z' }),
  ])
  const user = renderPage()
  await user.click(await screen.findByRole('button', { name: 'De restituit 1' }))
  await user.click(screen.getByRole('button', { name: /^Matei/ }))
  expect(await screen.findByText(/Orice sumă reținută trebuie justificată/)).toBeInTheDocument()
  expect(screen.getByText(/Ulterior a anulat și organizatorul/)).toBeInTheDocument()
})

test('dacă anulările nu se încarcă, plățile rămân folosibile și se poate reîncerca', async () => {
  vi.mocked(getAdminPayments).mockResolvedValue([adminPayment()])
  vi.mocked(getCampCancellations).mockRejectedValueOnce(new Error('down')).mockResolvedValue([])
  const user = renderPage()
  expect(await screen.findByText('Andreea Popescu')).toBeInTheDocument()
  await user.click(screen.getByRole('button', { name: 'De restituit' }))
  expect(await screen.findByText('Nu am putut încărca banii de restituit.')).toBeInTheDocument()
  await user.click(screen.getByRole('button', { name: /Încearcă din nou|Reîncearcă/ }))
  expect(await screen.findByText('Nu sunt bani de restituit.')).toBeInTheDocument()
})

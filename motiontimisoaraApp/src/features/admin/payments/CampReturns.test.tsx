import { vi } from 'vitest'
import { act, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'

import { toast } from 'sonner'

import AdminPaymentsPage from './AdminPaymentsPage'
import { getAdminPayments, refundPayment, type AdminPayment } from '@/api/payments/admin-payments'
import {
  cancelCampEnrollment,
  confirmCampRefund,
  getCampCancellations,
  getPaymentEnrollmentId,
  type CampCancellation,
} from '@/api/payments/camp-cancellations'
import { retainCampDeposit } from '@/api/payments/camp-retention'
import { adminPayment } from '@/test/admin-payment-fixture'
import { returnState } from './camp-returns'
import { paymentsCsv, refundableAmount, statusLabel } from './payment-history'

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
vi.mock('@/api/payments/camp-retention', () => ({ retainCampDeposit: vi.fn() }))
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
  retained: 0,
  retainedReason: null,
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
    [deposit({ ...cancelled, undecided_amount: 10000 }), 'De decis suma', 10000],
    [deposit({ ...cancelled, undecided_amount: 0 }), 'Sumă reținută', 10000],
    [deposit(cancelled), 'Înscriere anulată', 10000],
    [deposit({ ...cancelled, refunds: [REFUND] }), 'De restituit', 0],
    [
      deposit({
        ...cancelled,
        amount_refunded: 4000,
        collected_amount: 6000,
        undecided_amount: 0,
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

test('o restituire parțială nu închide decizia; reținerea restului o închide', () => {
  expect(returnState(cancellation({ returned: 2000, undecided: 8000 }))).toBe('decide')
  expect(returnState(cancellation({ returned: 2000, undecided: 0, retained: 8000 }))).toBe(
    'settled',
  )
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
  expect(
    within(sheet).getByText(/Participantul vede motivul.*Nu scrie nume sau date medicale\./),
  ).toBeInTheDocument()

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
  expect(toast.success).toHaveBeenCalledWith('Înscrierea a fost anulată. De decis: 100,00 lei.')
})

test('anularea se oprește dacă avansul a fost confirmat între timp', async () => {
  vi.mocked(getAdminPayments)
    .mockResolvedValueOnce([deposit({ deposit_paid_at: null, collected_amount: 0 })])
    .mockResolvedValue([deposit()])
  const user = renderPage()
  await user.click(await screen.findByRole('button', { name: /Detalii plată Andreea Popescu/ }))
  const sheet = await screen.findByRole('dialog')
  await user.click(within(sheet).getByRole('button', { name: 'Anulează înscrierea' }))
  await user.click(within(sheet).getByRole('button', { name: 'Organizatorul' }))
  await user.type(within(sheet).getByLabelText('Motivul anulării'), 'Vreme rea')
  await user.click(within(sheet).getByRole('button', { name: 'Anulează înscrierea' }))
  const dialog = await screen.findByRole('alertdialog')
  expect(dialog).toHaveTextContent('A anulat organizatorul. Nu sunt bani de restituit.')
  expect(within(dialog).getByRole('button', { name: 'Renunță' })).toBeInTheDocument()
  await user.click(within(dialog).getByRole('button', { name: 'Da, anulează înscrierea' }))
  await waitFor(() =>
    expect(toast.error).toHaveBeenCalledWith(
      'Situația s-a schimbat între timp. Verifică din nou suma.',
    ),
  )
  expect(cancelCampEnrollment).not.toHaveBeenCalled()
  expect(await within(sheet).findByText(/100,00 lei, trece la „De restituit”/)).toBeInTheDocument()
})

test.each([
  [0, 800, '12,00', 0],
  [0, 800, '12,00', 2000],
  [800, 1500, '5,00', 0],
  [800, 2000, '0,00', 0],
  [800, 800, '12,00', 0],
  [800, 0, '12,00', 0],
] as const)(
  'încasat net la avans de 20 lei: lista are %i bani restituiți, anularea are %i, net %s lei, în curs %i',
  async (previous, returned, expected, pending) => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    const record = (value: number) =>
      cancellation({ collected: 2000, returned: value, undecided: 2000 - value })
    vi.mocked(getCampCancellations).mockResolvedValue([record(previous)])
    vi.mocked(getAdminPayments).mockResolvedValue([
      deposit({
        enrollment_status: 'CANCELLED',
        deposit_amount: 2000,
        balance_amount: 0,
        refunds: pending ? [{ ...REFUND, amount: pending }] : [],
        amount_refunded: previous,
        collected_amount: 2000 - previous,
      }),
    ])
    render(
      <QueryClientProvider client={client}>
        <AdminPaymentsPage />
      </QueryClientProvider>,
    )
    await userEvent.click(await screen.findByRole('button', { name: /Detalii plată Andreea/ }))
    const sheet = within(await screen.findByRole('dialog'))
    await sheet.findByText('Încasat net')
    if (previous === 0 && !pending) {
      await userEvent.click(sheet.getByRole('button', { name: 'Rambursează' }))
      expect(sheet.getByRole('button', { name: 'Tot (20,00 lei)' })).toBeInTheDocument()
      await userEvent.type(sheet.getByLabelText('Motiv (apare în istoric)'), 'Restituire')
      await userEvent.click(sheet.getByRole('button', { name: 'Rambursează 20,00 lei' }))
      expect(await screen.findByText(/Rambursezi 20,00 lei către/)).toBeInTheDocument()
    }
    act(() => {
      client.setQueryData(['camp-cancellations'], [record(returned)])
    })
    await waitFor(() =>
      expect(sheet.getByText('Încasat net').nextElementSibling).toHaveTextContent(
        new RegExp('^' + expected + ' lei$'),
      ),
    )
    expect(screen.queryByText(/Rambursezi 20,00 lei către/)).toBeNull()
    if (expected === '0,00' || pending) {
      expect(sheet.queryByRole('button', { name: /Rambursează/ })).toBeNull()
    } else {
      if (previous !== 0) await userEvent.click(sheet.getByRole('button', { name: 'Rambursează' }))
      expect(sheet.getByRole('button', { name: 'Tot (' + expected + ' lei)' })).toBeInTheDocument()
      expect(
        sheet.getByRole('button', { name: 'Rambursează ' + expected + ' lei' }),
      ).toBeInTheDocument()
    }
    expect(refundPayment).not.toHaveBeenCalled()
    expect(retainCampDeposit).not.toHaveBeenCalled()
  },
)

test('reținerea se oprește dacă organizatorul a anulat între timp', async () => {
  vi.mocked(getCampCancellations)
    .mockResolvedValueOnce([cancellation()])
    .mockResolvedValue([cancellation({ organizerCancelledAt: '2026-11-08T08:00:00Z' })])
  const user = renderPage()
  await user.click(await screen.findByRole('button', { name: 'De restituit 1' }))
  await user.click(screen.getByRole('button', { name: /^Matei/ }))
  const sheet = await screen.findByRole('dialog')
  await user.click(within(sheet).getByRole('button', { name: 'Reține 100,00 lei' }))
  await user.type(within(sheet).getByLabelText('Motivul reținerii'), 'Conform condițiilor')
  await user.click(within(sheet).getByRole('button', { name: 'Reține 100,00 lei' }))
  await user.click(await screen.findByRole('button', { name: 'Da, reține suma' }))
  await waitFor(() => expect(toast.error).toHaveBeenCalled())
  expect(retainCampDeposit).not.toHaveBeenCalled()
  expect(await within(sheet).findByText(/Ulterior a anulat și organizatorul/)).toBeInTheDocument()
})

test('fișierul CSV arată avansul încasat, ca lista', () => {
  const row = paymentsCsv([deposit({ enrollment_status: 'CANCELLED', undecided_amount: 0 })])
  expect(row).toContain(';Cash;100,00;0,00;Sumă reținută;')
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
  const confirm = await screen.findByRole('button', { name: 'Da, rambursează' })
  act(() => {
    confirm.click()
    confirm.click()
  })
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
  expect(refundPayment).toHaveBeenCalledTimes(1)
})

test('suma nedecisă se reține cu motiv, după întrebare', async () => {
  vi.mocked(getCampCancellations).mockResolvedValue([
    cancellation({ returned: 2000, undecided: 8000 }),
  ])
  vi.mocked(retainCampDeposit).mockResolvedValue(true)
  const user = renderPage()
  await user.click(await screen.findByRole('button', { name: 'De restituit 1' }))
  await user.click(screen.getByRole('button', { name: /^Matei/ }))
  const sheet = await screen.findByRole('dialog')
  await user.click(within(sheet).getByRole('button', { name: 'Reține 80,00 lei' }))
  expect(within(sheet).getByText(/Participantul vede suma și motivul/)).toBeInTheDocument()
  await user.click(within(sheet).getByRole('button', { name: 'Reține 80,00 lei' }))
  expect(within(sheet).getByText('Scrie motivul (minim 3 caractere).')).toBeInTheDocument()
  await user.type(within(sheet).getByLabelText('Motivul reținerii'), ' Conform condițiilor ')
  await user.click(within(sheet).getByRole('button', { name: 'Reține 80,00 lei' }))
  expect(retainCampDeposit).not.toHaveBeenCalled()
  await user.click(await screen.findByRole('button', { name: 'Da, reține suma' }))
  await waitFor(() =>
    expect(retainCampDeposit).toHaveBeenCalledWith({
      enrollmentId: 'e1',
      amount: 8000,
      reason: 'Conform condițiilor',
    }),
  )
})

test('plata arată suma reținută și nu mai cere o decizie', async () => {
  vi.mocked(getAdminPayments).mockResolvedValue([
    deposit({ enrollment_status: 'CANCELLED', balance_amount: 0 }),
  ])
  vi.mocked(getCampCancellations).mockResolvedValue([
    cancellation({
      undecided: 0,
      retained: 10000,
      history: [
        {
          event: 'retained',
          at: '2026-11-07T08:00:00Z',
          role: 'ADMIN',
          name: 'Ioana Admin',
          reason: 'Conform condițiilor',
          refundId: null,
          amount: 10000,
          status: null,
        },
      ],
    }),
  ])
  const user = renderPage()
  expect(await screen.findByRole('button', { name: 'De restituit 0' })).toBeInTheDocument()
  expect(await screen.findByText('Sumă reținută')).toBeInTheDocument()
  await user.click(screen.getByRole('button', { name: /Detalii plată Andreea Popescu/ }))
  const sheet = await screen.findByRole('dialog')
  expect(within(sheet).getByText('Sumă reținută: 100,00 lei')).toBeInTheDocument()
  expect(within(sheet).getByText('„Conform condițiilor”')).toBeInTheDocument()
  expect(within(sheet).queryByRole('button', { name: /^Reține/ })).toBeNull()
})

test('anularea organizatorului redeschide decizia, iar istoricul păstrează ambele rețineri', async () => {
  const retained = (at: string, reason: string) => ({
    event: 'retained' as const,
    at,
    role: 'ADMIN' as const,
    name: 'Ioana Admin',
    reason,
    refundId: null,
    amount: 10000,
    status: null,
  })
  vi.mocked(getCampCancellations).mockResolvedValue([
    cancellation({
      organizerCancelledAt: '2026-11-08T08:00:00Z',
      history: [
        retained('2026-11-07T08:00:00Z', 'Prima decizie'),
        retained('2026-11-09T08:00:00Z', 'A doua decizie'),
      ],
    }),
  ])
  const user = renderPage()
  await user.click(await screen.findByRole('button', { name: 'De restituit 1' }))
  await user.click(screen.getByRole('button', { name: /^Matei/ }))
  const sheet = await screen.findByRole('dialog')
  expect(within(sheet).getAllByText('Sumă reținută: 100,00 lei')).toHaveLength(2)
  expect(within(sheet).getByText('„Prima decizie”')).toBeInTheDocument()
  expect(within(sheet).getByText('„A doua decizie”')).toBeInTheDocument()
  expect(within(sheet).getByRole('button', { name: 'Reține 100,00 lei' })).toBeInTheDocument()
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

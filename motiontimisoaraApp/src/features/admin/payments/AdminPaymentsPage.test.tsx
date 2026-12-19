import { confirmCampInstallment } from '@/api/camp-deposit'
import { confirmCashPayment } from '@/api/payments/cash-payments'
import { vi } from 'vitest'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'

import AdminPaymentsPage from './AdminPaymentsPage'
import { getAdminPayments, refundPayment } from '@/api/payments/admin-payments'
import { adminPayment } from '@/test/admin-payment-fixture'

vi.mock('@/api/payments/admin-payments', () => ({
  ADMIN_PAYMENTS_QUERY_KEY: ['admin-payments'],
  getAdminPayments: vi.fn(),
  refundPayment: vi.fn(),
}))
vi.mock('@/api/payments/cash-payments', () => ({
  CASH_PAYMENTS_QUERY_KEY: ['cash-payments'],
  confirmCashPayment: vi.fn(),
}))
vi.mock('@/api/payments/refund-due', () => ({
  getRefundsDue: vi.fn(() => Promise.resolve([])),
}))
vi.mock('@/api/payments/camp-cancellations', () => ({
  CAMP_CANCELLATIONS_QUERY_KEY: ['camp-cancellations'],
  getCampCancellations: vi.fn(() => Promise.resolve([])),
}))
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }))

function renderPage() {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  render(
    <QueryClientProvider client={queryClient}>
      <AdminPaymentsPage />
    </QueryClientProvider>,
  )
}

beforeEach(() => {
  vi.mocked(getAdminPayments).mockReset()
  vi.mocked(refundPayment).mockReset()
})

test('arată cine a plătit, cum și când, grupat pe zile, cu totaluri', async () => {
  vi.mocked(getAdminPayments).mockResolvedValue([
    adminPayment(),
    adminPayment({
      id: 'p2',
      source: 'SUBSCRIPTION_INVOICE',
      kind: 'CLUB',
      offer_title: 'Club',
      payer_name: 'Club Delfinii',
      participant_name: null,
      receiver_name: 'Motion România',
      amount: 34900,
      paid_at: '2026-11-03T09:15:00Z',
    }),
  ])
  renderPage()

  const today = await screen.findByRole('region', { name: /4 noiembrie 2026/ })
  expect(within(today).getByText('Andreea Popescu')).toBeInTheDocument()
  expect(within(today).getByText(/Curs · Înot copii · Matei/)).toBeInTheDocument()
  expect(
    within(today).getByText(/10:42 · Visa •••• 4242 · către Club Delfinii/),
  ).toBeInTheDocument()
  expect(screen.getByRole('region', { name: /3 noiembrie 2026/ })).toHaveTextContent(
    'Abonament club · Club',
  )
  expect(screen.getByText('Încasat').nextSibling).toHaveTextContent('829,00 lei')
  expect(getAdminPayments).toHaveBeenCalledWith(
    expect.objectContaining({ from: expect.stringMatching(/Z$/), to: expect.stringMatching(/Z$/) }),
  )
})

test('rambursează parțial cu motiv, după confirmare, și spune cine suportă costul Stripe', async () => {
  const user = userEvent.setup()
  vi.mocked(getAdminPayments).mockResolvedValue([adminPayment()])
  vi.mocked(refundPayment).mockResolvedValue({ refundId: 'r1', status: 'succeeded' })
  renderPage()

  await user.click(await screen.findByRole('button', { name: /Detalii plată Andreea Popescu/ }))
  const sheet = await screen.findByRole('dialog')
  expect(within(sheet).getByText('Card prin Stripe · Visa •••• 4242')).toBeInTheDocument()
  expect(within(sheet).getByText('8,20 lei')).toBeInTheDocument()
  await user.click(within(sheet).getByRole('button', { name: 'Rambursează' }))
  expect(
    within(sheet).getByText(
      /Costul Stripe nu se întoarce la rambursare: îl suportă antrenorul sau clubul/,
    ),
  ).toBeInTheDocument()

  await user.click(within(sheet).getByRole('button', { name: 'Parțial' }))
  await user.type(within(sheet).getByLabelText('Sumă (lei)'), '600')
  await user.click(within(sheet).getByRole('button', { name: 'Rambursează' }))
  expect(within(sheet).getByText('Poți rambursa cel mult 480,00 lei.')).toBeInTheDocument()
  expect(within(sheet).getByText('Scrie motivul (minim 3 caractere).')).toBeInTheDocument()

  await user.clear(within(sheet).getByLabelText('Sumă (lei)'))
  await user.type(within(sheet).getByLabelText('Sumă (lei)'), '120')
  await user.type(within(sheet).getByLabelText('Motiv (apare în istoric)'), 'Ședință ratată')
  expect(within(sheet).queryByText(/Anulează și înscrierea/)).not.toBeInTheDocument()
  await user.click(within(sheet).getByRole('button', { name: 'Rambursează 120,00 lei' }))
  const confirm = await screen.findByRole('alertdialog', {
    name: 'Rambursezi 120,00 lei către Andreea Popescu?',
  })
  expect(refundPayment).not.toHaveBeenCalled()
  await user.click(within(confirm).getByRole('button', { name: 'Da, rambursează' }))
  await waitFor(() =>
    expect(refundPayment).toHaveBeenCalledWith(
      {
        source: 'PAYMENT',
        id: 'p1',
        amount: 12000,
        reason: 'Ședință ratată',
        cancelEnrollment: false,
      },
      expect.anything(),
    ),
  )
})

test('o plată fără contul Stripe al organizatorului se rambursează din contul platformei', async () => {
  const user = userEvent.setup()
  vi.mocked(getAdminPayments).mockResolvedValue([
    adminPayment({ transferred: false, receiver_name: 'Motion România', stripe_fee_amount: null }),
  ])
  renderPage()

  await user.click(await screen.findByRole('button', { name: /Detalii plată Andreea Popescu/ }))
  const sheet = await screen.findByRole('dialog')
  expect(within(sheet).getByText('Motion România')).toBeInTheDocument()
  await user.click(within(sheet).getByRole('button', { name: 'Rambursează' }))
  expect(within(sheet).getByText(/suma iese din contul platformei/)).toBeInTheDocument()
  expect(within(sheet).queryByText(/îl suportă antrenorul sau clubul/)).not.toBeInTheDocument()
})

test.each([
  [
    'COACH',
    'Matei Ionescu',
    'Matei Ionescu (antrenor)',
    /Partea antrenorului Matei Ionescu se retrage.*îl suportă antrenorul\./,
  ],
  [
    'CLUB',
    'Club Delfinii',
    'Club Delfinii (club)',
    /Partea clubului Club Delfinii se retrage.*îl suportă clubul\./,
  ],
  [
    'UNKNOWN',
    'Cont Stripe necunoscut',
    'Cont Stripe necunoscut',
    /nu e al niciunui club sau antrenor din Motion\. Verifică în Stripe/,
  ],
] as const)(
  'primitorul %s apare în detaliu și în textul de rambursare',
  async (kind, name, label, note) => {
    const user = userEvent.setup()
    vi.mocked(getAdminPayments).mockResolvedValue([
      adminPayment({ receiver_kind: kind, receiver_name: name }),
    ])
    renderPage()

    expect(
      await screen.findByText(new RegExp(`· către ${label.replace(/[()]/g, '\\$&')}$`)),
    ).toBeInTheDocument()
    await user.click(await screen.findByRole('button', { name: /Detalii plată Andreea Popescu/ }))
    const sheet = await screen.findByRole('dialog')
    expect(within(sheet).getByText(label)).toBeInTheDocument()
    await user.click(within(sheet).getByRole('button', { name: 'Rambursează' }))
    expect(within(sheet).getByText(note)).toBeInTheDocument()
    expect(within(sheet).queryByText(/îl suportă antrenorul sau clubul/)).not.toBeInTheDocument()
  },
)

test('detaliul arată costul Stripe reținut de platformă și ce ajunge la organizator, estimat până la decontare', async () => {
  const user = userEvent.setup()
  vi.mocked(getAdminPayments).mockResolvedValue([
    adminPayment({ platform_fee_amount: 1234, organizer_payout_amount: 46766 }),
    adminPayment({
      id: 'p2',
      payer_name: 'Ioana Pop',
      stripe_fee_amount: null,
      platform_fee_amount: 2500,
      organizer_payout_amount: 45500,
    }),
    adminPayment({ id: 'p3', payer_name: 'Dan Cash', method: 'CASH', stripe_fee_amount: null }),
  ])
  renderPage()

  await user.click(await screen.findByRole('button', { name: /Detalii plată Andreea Popescu/ }))
  let sheet = await screen.findByRole('dialog')
  expect(within(sheet).getByText('Cost Stripe reținut de platformă').nextSibling).toHaveTextContent(
    /^12,34 lei$/,
  )
  expect(within(sheet).getByText('Ajunge la organizator').nextSibling).toHaveTextContent(
    /^467,66 lei$/,
  )
  expect(
    within(sheet).queryByText('Sumele finale apar după decontarea Stripe.'),
  ).not.toBeInTheDocument()
  await user.keyboard('{Escape}')

  await user.click(await screen.findByRole('button', { name: /Detalii plată Ioana Pop/ }))
  sheet = await screen.findByRole('dialog')
  expect(within(sheet).getByText('Cost Stripe reținut de platformă').nextSibling).toHaveTextContent(
    /^cel mult 25,00 lei$/,
  )
  expect(within(sheet).getByText('Ajunge la organizator').nextSibling).toHaveTextContent(
    /^cel puțin 455,00 lei$/,
  )
  expect(within(sheet).getByText('Sumele finale apar după decontarea Stripe.')).toBeInTheDocument()
  await user.keyboard('{Escape}')

  await user.click(await screen.findByRole('button', { name: /Detalii plată Dan Cash/ }))
  sheet = await screen.findByRole('dialog')
  expect(within(sheet).queryByText('Cost Stripe reținut de platformă')).not.toBeInTheDocument()
  expect(within(sheet).queryByText('Ajunge la organizator')).not.toBeInTheDocument()
})

test('după o rambursare, suma pentru organizator scade cu partea retrasă din transfer', async () => {
  const user = userEvent.setup()
  vi.mocked(getAdminPayments).mockResolvedValue([
    adminPayment({
      amount: 48000,
      amount_refunded: 20000,
      platform_fee_amount: 1234,
      organizer_payout_amount: 46766,
    }),
  ])
  renderPage()

  await user.click(await screen.findByRole('button', { name: /Detalii plată Andreea Popescu/ }))
  const sheet = await screen.findByRole('dialog')
  expect(within(sheet).queryByText('Ajunge la organizator')).not.toBeInTheDocument()
  expect(
    within(sheet).getByText('Ajunge la organizator după rambursări').nextSibling,
  ).toHaveTextContent(/^267,66 lei$/)
  expect(within(sheet).getByText('Cost Stripe reținut de platformă').nextSibling).toHaveTextContent(
    /^12,34 lei$/,
  )
})

test('după rambursarea totală, organizatorul rămâne cu costul Stripe de plătit', async () => {
  const user = userEvent.setup()
  vi.mocked(getAdminPayments).mockResolvedValue([
    adminPayment({
      amount: 48000,
      amount_refunded: 48000,
      platform_fee_amount: 1234,
      organizer_payout_amount: 46766,
    }),
  ])
  renderPage()

  await user.click(await screen.findByRole('button', { name: /Detalii plată Andreea Popescu/ }))
  const sheet = await screen.findByRole('dialog')
  expect(
    within(sheet).getByText('Ajunge la organizator după rambursări').nextSibling,
  ).toHaveTextContent(/^−12,34 lei \(costul Stripe rămâne la organizator\)$/)
})

test('rambursarea totală poate anula și înscrierea', async () => {
  const user = userEvent.setup()
  vi.mocked(getAdminPayments).mockResolvedValue([adminPayment()])
  vi.mocked(refundPayment).mockResolvedValue({ refundId: 'r1', status: 'pending' })
  renderPage()

  await user.click(await screen.findByRole('button', { name: /Detalii plată Andreea Popescu/ }))
  const sheet = await screen.findByRole('dialog')
  await user.click(within(sheet).getByRole('button', { name: 'Rambursează' }))
  await user.type(within(sheet).getByLabelText('Motiv (apare în istoric)'), 'Curs anulat')
  await user.click(within(sheet).getByRole('checkbox'))
  await user.click(within(sheet).getByRole('button', { name: 'Rambursează 480,00 lei' }))
  await user.click(await screen.findByRole('button', { name: 'Da, rambursează' }))
  await waitFor(() =>
    expect(refundPayment).toHaveBeenCalledWith(
      { source: 'PAYMENT', id: 'p1', amount: 48000, reason: 'Curs anulat', cancelEnrollment: true },
      expect.anything(),
    ),
  )
})

test('filtrele și căutarea au stare goală cu ștergerea filtrelor', async () => {
  const user = userEvent.setup()
  vi.mocked(getAdminPayments).mockResolvedValue([adminPayment()])
  renderPage()
  await screen.findByText('Andreea Popescu')
  await user.type(screen.getByRole('searchbox'), 'nimeni')
  expect(screen.getByText('Nicio plată pentru filtrele alese.')).toBeInTheDocument()
  await user.click(screen.getByRole('button', { name: 'Șterge filtrele' }))
  expect(screen.getByText('Andreea Popescu')).toBeInTheDocument()
})

test('eroarea de încărcare se poate reîncerca, iar perioada fără plăți are stare goală', async () => {
  const user = userEvent.setup()
  vi.mocked(getAdminPayments).mockRejectedValueOnce(new Error('down')).mockResolvedValue([])
  renderPage()
  expect(await screen.findByText('Nu am putut încărca plățile.')).toBeInTheDocument()
  await user.click(screen.getByRole('button', { name: /Încearcă din nou|Reîncearcă/ }))
  expect(await screen.findByText('Nicio plată în perioada aleasă.')).toBeInTheDocument()
  expect(screen.getByRole('button', { name: /Export CSV/ })).toBeDisabled()
})

test('intervalul personalizat schimbă perioada cerută', async ({ onTestFinished }) => {
  vi.setSystemTime(new Date(2026, 10, 26, 12))
  onTestFinished(() => {
    vi.useRealTimers()
  })
  const user = userEvent.setup()
  vi.mocked(getAdminPayments).mockResolvedValue([])
  renderPage()
  await screen.findByText('Nicio plată în perioada aleasă.')
  await user.click(screen.getByRole('button', { name: 'Interval' }))
  expect(screen.getByLabelText('De la')).toBeInTheDocument()
  await user.click(screen.getByRole('button', { name: 'Azi' }))
  await waitFor(() => expect(getAdminPayments).toHaveBeenCalledTimes(2))
})

vi.mock('@/api/camp-deposit', () => ({ confirmCampInstallment: vi.fn() }))

test.each([
  ['DEPOSIT', 'Confirmă avansul', '100,00 lei'],
  ['BALANCE', 'Confirmă soldul', '380,00 lei'],
])('confirmă exclusiv tranșa %s la tabere', async (part, label, amount) => {
  const paid = part === 'BALANCE'
  vi.clearAllMocks()
  vi.mocked(getAdminPayments).mockResolvedValue([
    adminPayment({
      kind: 'CAMP',
      method: 'CASH',
      status: 'PENDING',
      paid_at: null,
      amount: 48000,
      deposit_amount: 10000,
      deposit_paid_at: paid ? '2026-11-04T10:00:00Z' : null,
      collected_amount: paid ? 10000 : 0,
      balance_amount: paid ? 38000 : 48000,
    }),
  ])
  const user = userEvent.setup()
  renderPage()
  await user.click(await screen.findByRole('button', { name: /Detalii plată Andreea Popescu/ }))
  expect(screen.queryByText('Confirmă încasarea')).toBeNull()
  await user.click(await screen.findByRole('button', { name: label }))
  expect(await screen.findByText(/S-au primit/)).toHaveTextContent(amount)
  expect(confirmCampInstallment).not.toHaveBeenCalled()
  await user.click(screen.getByRole('button', { name: 'Da, banii au fost primiți' }))
  await waitFor(() => expect(confirmCampInstallment).toHaveBeenCalledWith('p1', part))
  expect(confirmCashPayment).not.toHaveBeenCalled()
})

test.each(['CANCELLED', 'PENDING'])(
  'nu confirmă un avans fără sold disponibil (%s)',
  async (state) => {
    vi.mocked(getAdminPayments).mockResolvedValue([
      adminPayment({
        kind: 'CAMP',
        method: 'CASH',
        status: 'PENDING',
        enrollment_status: state,
        deposit_amount: 10000,
        deposit_paid_at: null,
        balance_amount: state === 'CANCELLED' ? 48000 : 0,
      }),
    ])
    renderPage()
    const user = userEvent.setup()
    await user.click(await screen.findByRole('button', { name: /Detalii plată Andreea Popescu/ }))
    expect(screen.queryByRole('button', { name: /Confirmă/ })).toBeNull()
  },
)

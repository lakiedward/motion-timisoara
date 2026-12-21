import { toast } from 'sonner'
import { MemoryRouter } from 'react-router-dom'
import { CashPaymentsNotice } from './CashPaymentsNotice'
import { vi } from 'vitest'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'

import { OFFLINE_ERROR } from '@/lib/connection'
import { queryClient as appClient } from '@/lib/query'
import CashPaymentsPage from './CashPaymentsPage'
import { confirmCashPayment, getCashPayments, type CashPayment } from '@/api/payments/cash-payments'

vi.mock('@/api/payments/cash-payments', () => ({
  CASH_PAYMENTS_QUERY_KEY: ['cash-payments'],
  getCashPayments: vi.fn(),
  confirmCashPayment: vi.fn(),
}))
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }))

import { confirmCampInstallment } from '@/api/camp-deposit'
vi.mock('@/api/camp-deposit', () => ({ confirmCampInstallment: vi.fn() }))
test.each([false, true])('confirm only one installment, paid deposit %s', async (paid) => {
  vi.clearAllMocks()
  const user = userEvent.setup()
  const row = {
    ...base,
    kind: 'CAMP' as const,
    deposit_amount: 10000,
    deposit_paid_at: paid ? '2026-10-29' : null,
  }
  vi.mocked(getCashPayments).mockResolvedValue([row])
  renderPage()
  await user.click(
    await screen.findByRole('button', { name: paid ? /Confirmă restul/ : /Confirmă avansul/ }),
  )
  expect(screen.getByRole('alertdialog')).toHaveTextContent(
    paid
      ? 'Înscrierea devine activă imediat.'
      : 'Locul este deja rezervat. Confirmi doar avansul. Înscrierea devine activă după confirmarea restului.',
  )
  expect(screen.getByRole('alertdialog')).toHaveTextContent(paid ? '300,00 lei' : '100,00 lei')
  await user.click(screen.getByRole('button', { name: 'Da, am primit banii' }))
  await waitFor(() =>
    expect(confirmCampInstallment).toHaveBeenCalledWith(
      base.payment_id,
      paid ? 'BALANCE' : 'DEPOSIT',
    ),
  )
  await waitFor(() =>
    expect(toast.success).toHaveBeenCalledWith(
      paid
        ? 'Încasarea a fost confirmată. Înscrierea este activă.'
        : 'Avans confirmat. Locul rămâne rezervat. Confirmă restul după ce îl primești.',
    ),
  )
  expect(confirmCashPayment).not.toHaveBeenCalled()
})
const base: CashPayment = {
  payment_id: 'payment-1',
  enrollment_id: 'enrollment-1',
  kind: 'COURSE',
  entity_id: 'course-1',
  offer_title: 'Înot pentru începători',
  participant_name: 'Ana Pop',
  is_adult: false,
  sessions: 8,
  amount: 40000,
  currency: 'RON',
  status: 'PENDING',
  created_at: '2026-10-28T10:00:00Z',
  paid_at: null,
}

function renderPage(
  queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } }),
) {
  render(
    <QueryClientProvider client={queryClient}>
      <CashPaymentsPage />
    </QueryClientProvider>,
  )
}

test('fără internet încasarea nu se trimite și nu pornește la reconectare', async () => {
  vi.clearAllMocks()
  const user = userEvent.setup()
  vi.mocked(getCashPayments).mockResolvedValue([base])
  renderPage(appClient)
  await user.click(await screen.findByRole('button', { name: /^Confirmă/ }))
  const connection = vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false)
  window.dispatchEvent(new Event('offline'))
  await user.click(screen.getByRole('button', { name: 'Da, am primit banii' }))
  await waitFor(() => expect(toast.error).toHaveBeenCalledWith(OFFLINE_ERROR))
  expect(screen.getByRole('button', { name: 'Da, am primit banii' })).toBeEnabled()
  connection.mockRestore()
  window.dispatchEvent(new Event('online'))
  await appClient.resumePausedMutations()
  expect(confirmCashPayment).not.toHaveBeenCalled()
  appClient.clear()
})

test('confirmă o plată cash de curs numai din fereastra cu suma', async () => {
  const user = userEvent.setup()
  vi.mocked(getCashPayments).mockResolvedValue([
    base,
    {
      ...base,
      payment_id: 'payment-2',
      kind: 'CAMP',
      entity_id: 'camp-1',
      offer_title: 'Tabăra de vară',
      participant_name: 'Ion',
      sessions: null,
      status: 'SUCCEEDED',
      paid_at: '2026-10-27T10:00:00Z',
    },
  ])
  vi.mocked(confirmCashPayment).mockResolvedValue()
  renderPage()

  const group = await screen.findByRole('region', { name: 'Înot pentru începători' })
  expect(within(group).getByText('Ana Pop')).toBeInTheDocument()
  expect(within(group).getByText(/8 ședințe/)).toBeInTheDocument()
  expect(screen.queryByText('Ion')).not.toBeInTheDocument()

  await user.click(within(group).getByRole('button', { name: /Confirmă încasarea/ }))
  const dialog = await screen.findByRole('alertdialog', {
    name: /Ai primit 400,00 lei de la Ana Pop\?/,
  })
  expect(within(dialog).getByText(/Curs · Înot pentru începători/)).toBeInTheDocument()
  await user.click(within(dialog).getByRole('button', { name: 'Anulează' }))
  expect(confirmCashPayment).not.toHaveBeenCalled()

  await user.click(within(group).getByRole('button', { name: /Confirmă încasarea/ }))
  await user.click(await screen.findByRole('button', { name: 'Da, am primit banii' }))
  await waitFor(() => expect(confirmCashPayment).toHaveBeenCalledWith('payment-1'))

  await user.click(screen.getByRole('button', { name: /Încasate/ }))
  expect(await screen.findByText('Ion')).toBeInTheDocument()
  expect(screen.queryByRole('button', { name: /Confirmă încasarea/ })).not.toBeInTheDocument()
})

test('arată o stare goală când nu există plăți cash', async () => {
  vi.mocked(getCashPayments).mockResolvedValue([])
  renderPage()
  expect(await screen.findByText('Nu ai încă plăți cash.')).toBeInTheDocument()
})

test('arată eroarea cu reîncercare', async () => {
  vi.mocked(getCashPayments).mockRejectedValue(new Error('x'))
  renderPage()
  expect(await screen.findByText('Nu am putut încărca plățile cash.')).toBeInTheDocument()
  expect(screen.getByRole('button', { name: /Reîncearcă/ })).toBeInTheDocument()
})

test('în sumar mai rămâne de încasat numai soldul după avans', async () => {
  vi.mocked(getCashPayments).mockResolvedValue([
    {
      ...base,
      kind: 'CAMP',
      deposit_amount: 10000,
      deposit_paid_at: '2026-10-29',
      balance_amount: 30000,
    },
  ])
  render(
    <QueryClientProvider client={new QueryClient()}>
      <MemoryRouter>
        <CashPaymentsNotice to="/cash" />
      </MemoryRouter>
    </QueryClientProvider>,
  )
  expect(await screen.findByTestId('cash-payments-notice')).toHaveTextContent(
    '300,00 lei de încasat',
  )
})

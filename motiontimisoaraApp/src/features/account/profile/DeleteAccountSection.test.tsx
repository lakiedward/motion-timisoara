import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { onlineManager, QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { vi } from 'vitest'

import { DeleteAccountSection } from './DeleteAccountSection'

const api = vi.hoisted(() => ({ getMyEnrollments: vi.fn() }))
const deletion = vi.hoisted(() => {
  class AccountDeletionError extends Error {}
  return {
    AccountDeletionError,
    ACCOUNT_DELETION_ERROR: 'eroare generală',
    deleteMyAccount: vi.fn(),
    signOutDeletedAccount: vi.fn(),
  }
})
const refunds = vi.hoisted(() => ({ getCampCancellations: vi.fn() }))
const toasts = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }))

vi.mock('@/api/account', () => api)
vi.mock('@/api/account-deletion', () => deletion)
vi.mock('@/api/payments/camp-cancellations', () => ({
  CAMP_CANCELLATIONS_QUERY_KEY: ['camp-cancellations'],
  ...refunds,
}))
vi.mock('sonner', () => ({ toast: toasts }))

function renderSection() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={['/account/profile']}>
        <Routes>
          <Route path="/account/profile" element={<DeleteAccountSection userId="parent-1" />} />
          <Route path="/" element={<p>pagina principală</p>} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  )
}

beforeEach(() => {
  api.getMyEnrollments.mockReset()
  api.getMyEnrollments.mockResolvedValue([
    { id: 'e1', status: 'ACTIVE' },
    { id: 'e2', status: 'ACTIVE' },
    { id: 'e3', status: 'CANCELLED' },
  ])
  deletion.deleteMyAccount.mockReset()
  deletion.signOutDeletedAccount.mockReset()
  toasts.success.mockReset()
  toasts.error.mockReset()
})

afterEach(() => onlineManager.setOnline(true))

test('offline, ștergerea așteaptă avertismentul și apoi spune că nu a putut verifica', async () => {
  let drop: (reason: Error) => void = () => {}
  api.getMyEnrollments.mockReturnValue(new Promise((_, reject) => (drop = reject)))
  onlineManager.setOnline(false)
  const user = userEvent.setup()
  renderSection()
  await user.click(screen.getByRole('button', { name: 'Șterge contul' }))
  await user.click(
    await screen.findByRole('checkbox', { name: 'Am înțeles că ștergerea este definitivă.' }),
  )
  const confirm = screen.getAllByRole('button', { name: 'Șterge contul' }).at(-1)!
  expect(api.getMyEnrollments).toHaveBeenCalled()
  expect(confirm).toBeDisabled()
  drop(new Error('offline'))
  expect(await screen.findByRole('alert')).toHaveTextContent(
    'Nu am putut verifica dacă ai înscrieri active sau bani de recuperat.',
  )
  expect(deletion.deleteMyAccount).not.toHaveBeenCalled()
})

test('cardul nu citește înscrierile până nu se deschide dialogul', () => {
  renderSection()
  expect(screen.getByText('Ștergerea contului')).toBeInTheDocument()
  expect(api.getMyEnrollments).not.toHaveBeenCalled()
})

test('dialogul arată ce se șterge, ce rămâne și avertizează despre înscrierile active', async () => {
  const user = userEvent.setup()
  renderSection()
  await user.click(screen.getByRole('button', { name: 'Șterge contul' }))
  const dialog = await screen.findByRole('alertdialog')
  expect(dialog).toHaveTextContent('Se șterg definitiv')
  expect(dialog).toHaveTextContent('Rămân în evidențe')
  expect(await screen.findByRole('alert')).toHaveTextContent('Ai 2 înscrieri active. Se anulează')
  const confirm = screen.getAllByRole('button', { name: 'Șterge contul' }).at(-1)!
  expect(confirm).toBeDisabled()
  expect(screen.getByRole('button', { name: 'Anulează' })).toHaveFocus()
})

test('după bifă șterge contul, anunță și duce pe pagina principală', async () => {
  deletion.deleteMyAccount.mockResolvedValue('anonymized')
  const user = userEvent.setup()
  renderSection()
  await user.click(screen.getByRole('button', { name: 'Șterge contul' }))
  await screen.findByRole('alert')
  await user.click(
    screen.getByRole('checkbox', { name: 'Am înțeles că ștergerea este definitivă.' }),
  )
  await user.click(screen.getAllByRole('button', { name: 'Șterge contul' }).at(-1)!)
  await waitFor(() => expect(deletion.deleteMyAccount).toHaveBeenCalledWith('parent-1'))
  expect(await screen.findByText('pagina principală')).toBeInTheDocument()
  expect(toasts.success).toHaveBeenCalledWith('Contul tău a fost șters.')
  expect(deletion.signOutDeletedAccount).toHaveBeenCalled()
})

test('o eroare lasă dialogul deschis și arată mesajul', async () => {
  deletion.deleteMyAccount.mockRejectedValue(new deletion.AccountDeletionError('doar părinte'))
  api.getMyEnrollments.mockResolvedValue([])
  const user = userEvent.setup()
  renderSection()
  await user.click(screen.getByRole('button', { name: 'Șterge contul' }))
  await user.click(await screen.findByRole('checkbox'))
  await waitFor(() =>
    expect(screen.getAllByRole('button', { name: 'Șterge contul' }).at(-1)).toBeEnabled(),
  )
  await user.click(screen.getAllByRole('button', { name: 'Șterge contul' }).at(-1)!)
  await waitFor(() => expect(toasts.error).toHaveBeenCalledWith('doar părinte'))
  expect(screen.getByRole('alertdialog')).toBeInTheDocument()
  expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  expect(deletion.signOutDeletedAccount).not.toHaveBeenCalled()
})

test.each([
  [{ owed: 30000, undecided: 0, returned: 0 }, true],
  [{ owed: 0, undecided: 30000, returned: 0 }, true],
  [{ owed: 0, undecided: 0, returned: 30000 }, false],
])(
  'banii de recuperat de la o tabără sunt anunțați înainte de ștergere: %j',
  async (row, warns) => {
    api.getMyEnrollments.mockResolvedValue([
      { id: 'e1', status: 'CANCELLED', payments: [{ deposit_amount: 30000 }] },
    ])
    refunds.getCampCancellations.mockResolvedValue([row])
    renderSection()
    await userEvent.click(screen.getByRole('button', { name: 'Șterge contul' }))
    await waitFor(() => expect(refunds.getCampCancellations).toHaveBeenCalled())
    if (warns) expect(await screen.findByRole('alert')).toHaveTextContent('Ai de recuperat bani')
    else expect(screen.queryByRole('alert')).not.toBeInTheDocument()
    await userEvent.click(screen.getByRole('checkbox'))
    expect(screen.getAllByRole('button', { name: 'Șterge contul' }).at(-1)).toBeEnabled()
  },
)

test.each([
  ['avans plătit, în așteptare', 'PENDING', '2026-12-01T10:00:00Z', '2099-07-08', true],
  ['avans neplătit', 'PENDING', null, '2099-07-08', false],
  ['tabără încheiată', 'PENDING', '2020-01-01T10:00:00Z', '2020-07-08', false],
])('o înscriere încă valabilă la tabără: %s', async (_case, status, paidAt, end, warns) => {
  api.getMyEnrollments.mockResolvedValue([
    {
      id: 'e1',
      kind: 'CAMP',
      status,
      offer: { schedule: { type: 'period', start: end, end } },
      payments: [
        { amount: 120000, status: 'PENDING', deposit_amount: 30000, deposit_paid_at: paidAt },
      ],
    },
  ])
  renderSection()
  await userEvent.click(screen.getByRole('button', { name: 'Șterge contul' }))
  await userEvent.click(await screen.findByRole('checkbox'))
  await waitFor(() =>
    expect(screen.getAllByRole('button', { name: 'Șterge contul' }).at(-1)).toBeEnabled(),
  )
  if (warns)
    expect(screen.getByRole('alert')).toHaveTextContent(
      'Ai plătit pentru o înscriere la tabără. Odată cu contul se anulează și înscrierea, iar banii nu se restituie automat. După ștergerea contului nu mai avem numele',
    )
  else expect(screen.queryByRole('alert')).not.toBeInTheDocument()
})

test('banii de recuperat și înscrierea plătită încă valabilă apar împreună', async () => {
  const deposit = { amount: 120000, status: 'PENDING', deposit_amount: 30000 }
  api.getMyEnrollments.mockResolvedValue([
    { id: 'e1', kind: 'CAMP', status: 'CANCELLED', payments: [deposit] },
    {
      id: 'e2',
      kind: 'CAMP',
      status: 'PENDING',
      offer: { schedule: { type: 'period', start: '2099-07-01', end: '2099-07-08' } },
      payments: [{ ...deposit, deposit_paid_at: '2026-12-01T10:00:00Z' }],
    },
  ])
  refunds.getCampCancellations.mockResolvedValue([{ owed: 30000, undecided: 0, returned: 0 }])
  renderSection()
  await userEvent.click(screen.getByRole('button', { name: 'Șterge contul' }))
  await waitFor(() =>
    expect(screen.getByRole('alert')).toHaveTextContent(
      'Ai de recuperat bani pentru o înscriere anulată la tabără. Ai plătit și pentru o înscriere încă valabilă: se anulează odată cu contul, iar banii nu se restituie automat. După ștergerea contului nu mai avem numele, emailul și telefonul din cont ca să te contactăm. Stabilește restituirea cu organizatorul înainte să ștergi contul.',
    ),
  )
})

test('o verificare eșuată a banilor se vede și se poate relua, iar ștergerea rămâne posibilă', async () => {
  api.getMyEnrollments.mockResolvedValue([
    { id: 'e1', status: 'CANCELLED', payments: [{ deposit_amount: 30000 }] },
  ])
  refunds.getCampCancellations
    .mockRejectedValueOnce(new Error('offline'))
    .mockResolvedValue([{ owed: 30000, undecided: 0, returned: 0 }])
  renderSection()
  await userEvent.click(screen.getByRole('button', { name: 'Șterge contul' }))
  expect(await screen.findByRole('alert')).toHaveTextContent(
    'Nu am putut verifica dacă ai înscrieri active sau bani de recuperat. Încearcă din nou înainte să ștergi contul: după ștergere nu mai avem numele, emailul și telefonul din cont ca să te contactăm.',
  )
  await userEvent.click(screen.getByRole('checkbox'))
  expect(screen.getAllByRole('button', { name: 'Șterge contul' }).at(-1)).toBeEnabled()
  await userEvent.click(screen.getByRole('button', { name: 'Reîncearcă' }))
  expect(await screen.findByText(/Ai de recuperat bani/)).toBeInTheDocument()
  expect(screen.queryByText(/Nu am putut verifica/)).not.toBeInTheDocument()
})

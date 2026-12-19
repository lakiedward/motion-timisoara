import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { toast } from 'sonner'
import { beforeEach, expect, test, vi } from 'vitest'

import { getMyChildren, getMyEnrollments, type Child } from '@/api/account'
import { supabase } from '@/lib/supabase'
import ChildrenPage from '../ChildrenPage'

vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }))
vi.mock('@/lib/auth-context', () => ({ useAuth: () => ({ user: { id: 'parent' } }) }))
vi.mock('@/lib/supabase', () => ({ supabase: { rpc: vi.fn(), storage: { from: vi.fn() } } }))
vi.mock('@/api/account', () => ({
  childAge: () => 10,
  getMyChildren: vi.fn(),
  getMyEnrollments: vi.fn(),
  getMyChildHealthPending: vi.fn().mockResolvedValue([]),
  setChildHealthConsent: vi.fn(),
}))

const ana = { id: 'c1', name: 'Ana Spec', photo_storage_path: 'parent/c1/a.jpg' } as Child
const rpc = vi.mocked(supabase.rpc)
const removePhoto = vi.fn()
const empty = { has_history: false, card_payment_pending: false, active_enrollments: [] }

function server(previews: unknown[], results: unknown[] = []) {
  const take = (list: unknown[]) => (list.length > 1 ? list.shift() : list[0])
  rpc.mockImplementation(((name: string) => {
    const answer = take(name === 'get_child_deletion_preview' ? previews : results)
    return Promise.resolve(
      answer && typeof answer === 'object' && 'code' in answer
        ? { data: null, error: answer }
        : { data: answer, error: null },
    )
  }) as never)
}

async function openDialog() {
  render(
    <QueryClientProvider
      client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
    >
      <MemoryRouter>
        <ChildrenPage />
      </MemoryRouter>
    </QueryClientProvider>,
  )
  await userEvent.click(await screen.findByRole('button', { name: 'Șterge' }))
  return screen.findByRole('alertdialog', { name: 'Ștergi profilul lui Ana Spec?' })
}

const confirm = (dialog: HTMLElement) =>
  within(dialog).getByRole('button', { name: 'Șterge profilul' })
const deletions = () =>
  rpc.mock.calls.filter(([name]) => (name as string) === 'delete_child_profile')

beforeEach(() => {
  vi.clearAllMocks()
  vi.mocked(getMyChildren).mockResolvedValue([ana])
  vi.mocked(getMyEnrollments).mockResolvedValue([])
  removePhoto.mockResolvedValue({ data: [], error: null })
  vi.mocked(supabase.storage.from).mockReturnValue({ remove: removePhoto } as never)
})

test('a child without history is deleted completely, after confirmation', async () => {
  server([empty], [{ mode: 'deleted' }])
  const dialog = await openDialog()
  expect(within(dialog).getByRole('button', { name: 'Renunță' })).toHaveFocus()
  await within(dialog).findByText(
    'Ștergem profilul și toate datele copilului. Acțiunea nu se poate anula.',
  )
  expect(deletions()).toHaveLength(0)
  await userEvent.click(confirm(dialog))
  await waitFor(() => expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument())
  expect(deletions()[0][1]).toEqual({ p_child_id: 'c1', p_expect_history: false })
  expect(removePhoto).toHaveBeenCalledWith(['parent/c1/a.jpg'])
  expect(toast.success).toHaveBeenCalledWith('Profilul copilului a fost șters.')
  expect(getMyChildren).toHaveBeenCalledTimes(2)
})

test('unpaid enrollments are named when there is no history', async () => {
  server([
    {
      ...empty,
      active_enrollments: [
        { title: 'Înot', paid: false },
        { title: 'Înot', paid: false },
        { title: 'Tabără', paid: false },
      ],
    },
  ])
  const dialog = await openDialog()
  expect(
    await within(dialog).findByText(/și înscrierile neplătite: Înot, Tabără\./),
  ).toBeInTheDocument()
  expect(dialog).not.toHaveTextContent('Banii plătiți')
})

test('history keeps the records and warns about active enrollments and a card payment', async () => {
  server(
    [
      {
        has_history: true,
        card_payment_pending: true,
        active_enrollments: [{ title: 'Tabără', paid: true }],
      },
    ],
    [{ mode: 'anonymized' }],
  )
  const dialog = await openDialog()
  const warning = await within(dialog).findByRole('alert')
  expect(warning).toHaveTextContent(
    'Ana Spec are înscrieri active: Tabără. Le anulăm. Banii plătiți nu se restituie automat.',
  )
  expect(warning).toHaveTextContent('O plată cu cardul este în curs.')
  expect(dialog).toHaveTextContent('Din data nașterii păstrăm doar anul.')
  expect(dialog).toHaveTextContent('rămân, fără numele copilului')
  await userEvent.click(confirm(dialog))
  await waitFor(() => expect(deletions()[0][1]).toMatchObject({ p_expect_history: true }))
  expect(toast.success).toHaveBeenCalledWith(
    'Profilul a fost șters. Evidențele păstrate nu mai conțin numele copilului.',
  )
})

test.each([{ code: '500' }, null, { has_history: true }])(
  'an unverified history %j keeps deletion off until a successful retry',
  async (failure) => {
    server([failure, empty])
    const dialog = await openDialog()
    expect(await within(dialog).findByRole('alert')).toHaveTextContent(
      'Nu am putut verifica înscrierile și plățile copilului. Nu am șters nimic. Încearcă din nou.',
    )
    expect(confirm(dialog)).toBeDisabled()
    await userEvent.click(within(dialog).getByRole('button', { name: 'Reîncearcă' }))
    await waitFor(() => expect(confirm(dialog)).toBeEnabled())
    expect(deletions()).toHaveLength(0)
  },
)

test('history that appears meanwhile shows the correct text and asks again', async () => {
  const message = 'Situația copilului s-a schimbat. Citește din nou înainte să ștergi.'
  server(
    [empty, { ...empty, has_history: true }],
    [{ code: '22023', hint: 'child_history_changed', message }, { mode: 'anonymized' }],
  )
  const dialog = await openDialog()
  await waitFor(() => expect(confirm(dialog)).toBeEnabled())
  await userEvent.click(confirm(dialog))
  await waitFor(() => expect(toast.error).toHaveBeenCalledWith(message))
  await waitFor(() => expect(dialog).toHaveTextContent('rămân, fără numele copilului'))
  expect(removePhoto).not.toHaveBeenCalled()
  await userEvent.click(confirm(dialog))
  await waitFor(() => expect(deletions()).toHaveLength(2))
  expect(deletions()[1][1]).toMatchObject({ p_expect_history: true })
})

test('a payment being updated keeps the dialog ready for another try', async () => {
  server(
    [empty],
    [{ code: '22023', hint: 'child_payment_busy', message: 'ocupat' }, { mode: 'deleted' }],
  )
  const dialog = await openDialog()
  await waitFor(() => expect(confirm(dialog)).toBeEnabled())
  await userEvent.click(confirm(dialog))
  await waitFor(() =>
    expect(toast.error).toHaveBeenCalledWith(
      'O plată a copilului se actualizează chiar acum. Nu am șters nimic. Încearcă din nou în câteva secunde.',
    ),
  )
  expect(screen.getByRole('alertdialog')).toBeInTheDocument()
  await waitFor(() => expect(confirm(dialog)).toBeEnabled())
  await userEvent.click(confirm(dialog))
  await waitFor(() => expect(deletions()).toHaveLength(2))
  await waitFor(() => expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument())
})

test('a refused deletion says so and keeps the child', async () => {
  server([empty], [{ code: '42501', message: 'denied' }])
  const dialog = await openDialog()
  await waitFor(() => expect(confirm(dialog)).toBeEnabled())
  await userEvent.click(confirm(dialog))
  await waitFor(() => expect(toast.error).toHaveBeenCalledWith('Nu am putut șterge copilul.'))
  expect(screen.getByRole('alertdialog')).toBeInTheDocument()
  expect(removePhoto).not.toHaveBeenCalled()
})

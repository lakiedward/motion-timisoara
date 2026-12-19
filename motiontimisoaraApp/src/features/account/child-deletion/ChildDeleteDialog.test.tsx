import { onlineManager, QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { toast } from 'sonner'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'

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
const gone = { code: '42501', message: 'Copilul nu este în contul tău.' }
const lost = { code: '', message: 'TypeError: Failed to fetch' }
const empty = {
  has_history: false,
  card_payment_pending: false,
  active_enrollments: [],
  version: 'v1',
}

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

afterEach(() => {
  vi.restoreAllMocks()
  onlineManager.setOnline(true)
})

const reopen = async (dialog: HTMLElement) => {
  await userEvent.click(within(dialog).getByRole('button', { name: 'Renunță' }))
  await userEvent.click(screen.getByRole('button', { name: 'Șterge' }))
  return screen.findByRole('alertdialog')
}
const refusal = (hint: string) => ({ code: '22023', hint, message: 'refuzat' })

test('an unconfirmed deletion is remembered after the dialog is closed and reopened', async () => {
  server([empty, lost, lost, gone], [lost])
  const dialog = await openDialog()
  await waitFor(() => expect(confirm(dialog)).toBeEnabled())
  await userEvent.click(confirm(dialog))
  await within(dialog).findByRole('alert')
  const again = await reopen(dialog)
  expect(await within(again).findByRole('alert')).toHaveTextContent(
    'Nu am putut verifica dacă profilul a fost șters. Încearcă din nou.',
  )
  expect(again).not.toHaveTextContent('Nu am șters nimic')
  await userEvent.click(within(again).getByRole('button', { name: 'Reîncearcă' }))
  await waitFor(() =>
    expect(toast.success).toHaveBeenCalledWith('Profilul copilului a fost șters.'),
  )
  expect(deletions()).toHaveLength(1)
})

test('an unconfirmed deletion reopened without internet says both things', async () => {
  server([empty, lost, empty], [lost])
  const dialog = await openDialog()
  await waitFor(() => expect(confirm(dialog)).toBeEnabled())
  await userEvent.click(confirm(dialog))
  await within(dialog).findByRole('alert')
  const connection = vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false)
  const again = await reopen(dialog)
  expect(await within(again).findByRole('alert')).toHaveTextContent(
    'Nu ai internet. Nu am putut verifica dacă profilul a fost șters. Conectează-te și încearcă din nou.',
  )
  connection.mockReturnValue(true)
  await userEvent.click(within(again).getByRole('button', { name: 'Reîncearcă' }))
  await waitFor(() => expect(confirm(again)).toBeEnabled())
})

test.each([
  ['a successful read', [empty, lost, empty, lost], [lost], true],
  ['a busy refusal', [empty, lost], [refusal('child_payment_busy')], false],
  ['a changed refusal', [empty, lost], [refusal('child_history_changed')], false],
])('%s ends the doubt about an earlier attempt', async (_, previews, results, retry) => {
  server(previews, results)
  const dialog = await openDialog()
  await waitFor(() => expect(confirm(dialog)).toBeEnabled())
  await userEvent.click(confirm(dialog))
  if (retry) {
    await userEvent.click(await within(dialog).findByRole('button', { name: 'Reîncearcă' }))
    await waitFor(() => expect(confirm(dialog)).toBeEnabled())
  } else await waitFor(() => expect(toast.error).toHaveBeenCalled())
  const again = await reopen(dialog)
  expect(await within(again).findByRole('alert')).toHaveTextContent('Nu am șters nimic.')
})

test('a deletion pressed without internet says that the request did not leave', async () => {
  server([empty], [{ mode: 'deleted' }])
  const dialog = await openDialog()
  await waitFor(() => expect(confirm(dialog)).toBeEnabled())
  const connection = vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false)
  await userEvent.click(confirm(dialog))
  await waitFor(() =>
    expect(toast.error).toHaveBeenCalledWith(
      'Nu ai internet, deci cererea nu a plecat acum. Conectează-te și încearcă din nou.',
    ),
  )
  expect(confirm(dialog)).toBeEnabled()
  const again = await reopen(dialog)
  expect(await within(again).findByRole('alert')).toHaveTextContent(
    'Nu ai internet. Nu am putut verifica înscrierile și plățile copilului. Nu am șters nimic. Conectează-te și încearcă din nou.',
  )
  connection.mockReturnValue(true)
  expect(deletions()).toHaveLength(0)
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
  expect(deletions()[0][1]).toEqual({ p_child_id: 'c1', p_expect_history: false, p_version: 'v1' })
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
        version: 'v1',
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

test.each([{ code: '500' }, null, { has_history: true }, { ...empty, version: undefined }])(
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
    [empty, { ...empty, has_history: true, version: 'v2' }],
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
  expect(deletions()[1][1]).toMatchObject({ p_expect_history: true, p_version: 'v2' })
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
      'Datele copilului se actualizează chiar acum. Nu am șters nimic. Încearcă din nou în câteva secunde.',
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

test('a card payment confirmed while the dialog is open shows the new situation', async () => {
  const message = 'Situația copilului s-a schimbat. Citește din nou înainte să ștergi.'
  const enrolled = (paid: boolean, version: string) => ({
    has_history: true,
    card_payment_pending: !paid,
    active_enrollments: [{ title: 'Tabără', paid }],
    version,
  })
  server(
    [enrolled(false, 'pending'), enrolled(true, 'paid')],
    [{ code: '22023', hint: 'child_history_changed', message }, { mode: 'anonymized' }],
  )
  const dialog = await openDialog()
  await within(dialog).findByText(/O plată cu cardul este în curs/)
  await userEvent.click(confirm(dialog))
  await waitFor(() => expect(dialog).not.toHaveTextContent('O plată cu cardul este în curs'))
  expect(toast.error).toHaveBeenCalledWith(message)
  await waitFor(() => expect(confirm(dialog)).toBeEnabled())
  await userEvent.click(confirm(dialog))
  await waitFor(() => expect(deletions()).toHaveLength(2))
  expect(deletions().map(([, args]) => (args as { p_version: string }).p_version)).toEqual([
    'pending',
    'paid',
  ])
})

test('an answer lost after a successful deletion ends as deleted', async () => {
  server([empty, gone], [{ code: '', message: 'TypeError: Failed to fetch' }])
  const dialog = await openDialog()
  await waitFor(() => expect(confirm(dialog)).toBeEnabled())
  vi.mocked(getMyChildren).mockResolvedValue([])
  await userEvent.click(confirm(dialog))
  await waitFor(() => expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument())
  expect(toast.success).toHaveBeenCalledWith('Profilul copilului a fost șters.')
  expect(toast.error).not.toHaveBeenCalled()
  expect(removePhoto).toHaveBeenCalledWith(['parent/c1/a.jpg'])
  expect(deletions()).toHaveLength(1)
  await waitFor(() => expect(screen.queryByText('Ana Spec')).not.toBeInTheDocument())
})

test('while the connection is still down it never claims that nothing was deleted', async () => {
  server([empty, lost, gone], [lost])
  const dialog = await openDialog()
  await waitFor(() => expect(confirm(dialog)).toBeEnabled())
  await userEvent.click(confirm(dialog))
  expect(await within(dialog).findByRole('alert')).toHaveTextContent(
    'Nu am putut verifica dacă profilul a fost șters. Încearcă din nou.',
  )
  expect(dialog).not.toHaveTextContent('Nu am șters nimic')
  expect(toast.error).not.toHaveBeenCalled()
  await userEvent.click(within(dialog).getByRole('button', { name: 'Reîncearcă' }))
  await waitFor(() =>
    expect(toast.success).toHaveBeenCalledWith('Profilul copilului a fost șters.'),
  )
  expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument()
})

test('a deletion pressed offline fails at once and never starts by itself later', async () => {
  server([empty, lost, empty], [lost, { mode: 'deleted' }])
  const dialog = await openDialog()
  await waitFor(() => expect(confirm(dialog)).toBeEnabled())
  onlineManager.setOnline(false)
  await userEvent.click(confirm(dialog))
  expect(await within(dialog).findByRole('alert')).toHaveTextContent(
    'Nu am putut verifica dacă profilul a fost șters. Încearcă din nou.',
  )
  expect(within(dialog).getByRole('button', { name: 'Renunță' })).toBeEnabled()
  expect(deletions()).toHaveLength(1)
  onlineManager.setOnline(true)
  await userEvent.click(within(dialog).getByRole('button', { name: 'Reîncearcă' }))
  await waitFor(() => expect(confirm(dialog)).toBeEnabled())
  expect(deletions()).toHaveLength(1)
  await userEvent.click(within(dialog).getByRole('button', { name: 'Renunță' }))
  expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument()
})

test('a child deleted just before the connection dropped is confirmed after a retry', async () => {
  server([empty, lost, gone], [lost])
  const dialog = await openDialog()
  await waitFor(() => expect(confirm(dialog)).toBeEnabled())
  rpc.mockImplementationOnce((() => {
    onlineManager.setOnline(false)
    return Promise.resolve({ data: null, error: lost })
  }) as never)
  await userEvent.click(confirm(dialog))
  expect(await within(dialog).findByRole('alert')).toHaveTextContent(
    'Nu am putut verifica dacă profilul a fost șters.',
  )
  onlineManager.setOnline(true)
  await userEvent.click(within(dialog).getByRole('button', { name: 'Reîncearcă' }))
  await waitFor(() =>
    expect(toast.success).toHaveBeenCalledWith('Profilul copilului a fost șters.'),
  )
  expect(deletions()).toHaveLength(1)
})

test('a dialog opened offline says that nothing was read', async () => {
  server([empty, lost])
  onlineManager.setOnline(true)
  await userEvent.click(within(await openDialog()).getByRole('button', { name: 'Renunță' }))
  onlineManager.setOnline(false)
  await userEvent.click(screen.getByRole('button', { name: 'Șterge' }))
  const dialog = await screen.findByRole('alertdialog')
  expect(await within(dialog).findByRole('alert')).toHaveTextContent('Nu am șters nimic.')
})

test('a changed child that cannot be read again is never described as maybe deleted', async () => {
  server([empty, lost], [{ code: '22023', hint: 'child_history_changed', message: 'schimbat' }])
  const dialog = await openDialog()
  await waitFor(() => expect(confirm(dialog)).toBeEnabled())
  await userEvent.click(confirm(dialog))
  expect(await within(dialog).findByRole('alert')).toHaveTextContent(
    'Nu am putut verifica înscrierile și plățile copilului. Nu am șters nimic. Încearcă din nou.',
  )
})

test('a child missing before any deletion is not announced as deleted', async () => {
  server([gone])
  const dialog = await openDialog()
  expect(await within(dialog).findByRole('alert')).toHaveTextContent('Nu am șters nimic.')
  await userEvent.click(within(dialog).getByRole('button', { name: 'Reîncearcă' }))
  await within(dialog).findByRole('alert')
  expect(toast.success).not.toHaveBeenCalled()
})

test('an expired session after a lost answer is not announced as deleted', async () => {
  server(
    [
      empty,
      { code: '42501', message: 'permission denied for function get_child_deletion_preview' },
    ],
    [{ code: '', message: 'TypeError: Failed to fetch' }],
  )
  const dialog = await openDialog()
  await waitFor(() => expect(confirm(dialog)).toBeEnabled())
  await userEvent.click(confirm(dialog))
  expect(await within(dialog).findByRole('alert')).toHaveTextContent('Nu am putut verifica dacă')
  expect(toast.success).not.toHaveBeenCalled()
})

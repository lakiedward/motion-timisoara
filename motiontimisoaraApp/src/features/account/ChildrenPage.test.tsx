import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { MemoryRouter } from 'react-router-dom'
import { toast } from 'sonner'
import { beforeEach, expect, test, vi } from 'vitest'

import {
  deleteChild,
  getMyChildren,
  getMyEnrollments,
  type Child,
  type EnrollmentRow,
} from '@/api/account'
import ChildrenPage from './ChildrenPage'

vi.mock('@/lib/auth-context', () => ({
  useAuth: () => ({ user: { id: 'parent-547' } }),
}))

vi.mock('@/api/account', () => ({
  childAge: () => 10,
  deleteChild: vi.fn(),
  getMyChildren: vi.fn(),
  getMyEnrollments: vi.fn(),
  getMyChildHealthPending: vi.fn().mockResolvedValue([]),
  setChildHealthConsent: vi.fn(),
}))

vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }))

const ana = {
  id: 'c1',
  name: 'Ana Spec',
  birth_date: '2016-01-01',
  level: null,
  allergies: null,
  emergency_phone: null,
} as Child

function renderPage() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  render(
    <QueryClientProvider client={client}>
      <MemoryRouter>
        <ChildrenPage />
      </MemoryRouter>
    </QueryClientProvider>,
  )
}

beforeEach(() => {
  vi.clearAllMocks()
  vi.mocked(getMyEnrollments).mockResolvedValue([])
})

test('a failed load shows the error with retry, not the empty state', async () => {
  vi.mocked(getMyChildren).mockRejectedValueOnce(new Error('500')).mockResolvedValueOnce([ana])
  renderPage()
  expect(await screen.findByText('Nu am putut încărca copiii.')).toBeInTheDocument()
  expect(screen.queryByText('Niciun copil adăugat încă.')).not.toBeInTheDocument()
  await userEvent.click(screen.getByRole('button', { name: 'Reîncearcă' }))
  expect(await screen.findByText('Ana Spec')).toBeInTheDocument()
  expect(screen.getByRole('link', { name: 'Vezi prezența pentru Ana Spec' })).toHaveAttribute(
    'href',
    '/account/attendance?copil=c1',
  )
})

test('the empty state explains why and links to the new child form', async () => {
  vi.mocked(getMyChildren).mockResolvedValue([])
  renderPage()
  expect(
    await screen.findByText('Adaugă copilul ca să-l poți înscrie la cursuri.'),
  ).toBeInTheDocument()
  expect(screen.getByRole('link', { name: 'Adaugă primul copil' })).toHaveAttribute(
    'href',
    '/account/child/new',
  )
  expect(screen.getByRole('link', { name: 'Adaugă copil' })).toBeInTheDocument()
})

test('deleting asks in an app dialog that warns about active enrollments', async () => {
  const confirmSpy = vi.spyOn(window, 'confirm')
  vi.mocked(getMyChildren).mockResolvedValue([ana])
  vi.mocked(getMyEnrollments).mockResolvedValue([
    { child_id: 'c1', status: 'ACTIVE', offerTitle: 'Înot' } as EnrollmentRow,
  ])
  vi.mocked(deleteChild).mockResolvedValue(undefined)
  renderPage()
  expect(await screen.findByText('Înscris la: Înot')).toBeInTheDocument()
  await userEvent.click(screen.getByRole('button', { name: 'Șterge' }))
  const dialog = await screen.findByRole('alertdialog')
  expect(within(dialog).getByRole('alert')).toHaveTextContent(
    /^Ana Spec are înscrieri active: Înot\.$/,
  )
  expect(dialog).toHaveAccessibleDescription(
    'Dacă nu are plăți, plăți cu cardul începute sau eșuate, prezență sau rezultate, ștergem profilul, toate datele copilului și înscrierile lui. Acțiunea nu se poate anula.',
  )
  expect(within(dialog).getByRole('button', { name: 'Anulează' })).toHaveFocus()
  expect(deleteChild).not.toHaveBeenCalled()
  await userEvent.click(within(dialog).getByRole('button', { name: 'Șterge' }))
  expect(vi.mocked(deleteChild).mock.calls[0][0]).toBe('c1')
  expect(confirmSpy).not.toHaveBeenCalled()
})

test('unverified enrollments are said without promising what gets deleted', async () => {
  vi.mocked(getMyChildren).mockResolvedValue([ana])
  vi.mocked(getMyEnrollments).mockRejectedValue(new Error('500'))
  renderPage()
  await userEvent.click(await screen.findByRole('button', { name: 'Șterge' }))
  const dialog = await screen.findByRole('alertdialog')
  expect(await within(dialog).findByRole('alert')).toHaveTextContent(
    /^Nu am putut verifica înscrierile copilului\.$/,
  )
})

test('a child with history stays and the refusal remains in the dialog', async () => {
  vi.mocked(getMyChildren).mockResolvedValue([ana])
  vi.mocked(deleteChild).mockRejectedValue({ code: '23503', hint: 'child_has_history' })
  renderPage()
  await userEvent.click(await screen.findByRole('button', { name: 'Șterge' }))
  const dialog = await screen.findByRole('alertdialog')
  const confirm = within(dialog).getByRole('button', { name: 'Șterge' })
  await userEvent.click(confirm)
  expect(await within(dialog).findByRole('alert')).toHaveTextContent(
    'Profilul lui Ana Spec nu se poate șterge de aici, pentru că are o plată, o plată cu cardul începută sau eșuată, prezență sau rezultate. Nu am șters nimic. Datele de sănătate le poți șterge acum, retrăgând acordul din profilul copilului. Pentru celelalte date personale, scrie-ne din pagina de contact.',
  )
  expect(within(dialog).getByRole('link', { name: 'pagina de contact' })).toHaveAttribute(
    'href',
    '/contact',
  )
  expect(confirm).toBeDisabled()
  expect(within(dialog).getByRole('button', { name: 'Închide' })).toHaveFocus()
  expect(toast.error).not.toHaveBeenCalled()
  await userEvent.click(within(dialog).getByRole('button', { name: 'Închide' }))
  await userEvent.click(screen.getByRole('button', { name: 'Șterge' }))
  const again = await screen.findByRole('alertdialog')
  expect(within(again).queryByRole('alert')).not.toBeInTheDocument()
  expect(within(again).getByRole('button', { name: 'Șterge' })).toBeEnabled()
})

test.each([{ code: '23503' }, new Error('500')])(
  'another failure keeps the short message: %s',
  async (error) => {
    vi.mocked(getMyChildren).mockResolvedValue([ana])
    vi.mocked(deleteChild).mockRejectedValue(error)
    renderPage()
    await userEvent.click(await screen.findByRole('button', { name: 'Șterge' }))
    const dialog = await screen.findByRole('alertdialog')
    await userEvent.click(within(dialog).getByRole('button', { name: 'Șterge' }))
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith('Nu am putut șterge copilul.'))
    expect(within(dialog).queryByRole('alert')).not.toBeInTheDocument()
  },
)

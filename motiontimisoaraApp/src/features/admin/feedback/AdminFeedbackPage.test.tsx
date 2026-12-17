import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { MemoryRouter } from 'react-router-dom'
import { beforeEach, expect, test, vi } from 'vitest'

import AdminFeedbackPage from './AdminFeedbackPage'
import { feedbackFilters, feedbackQuestions } from './feedback-labels'
import {
  ADMIN_FEEDBACK_PAGE_SIZE,
  deleteAdminFeedbackAnswer,
  getAdminFeedback,
  setAdminFeedbackHidden,
  type AdminFeedbackAnswer,
} from '@/api/feedback/admin-feedback'

vi.mock('@/api/feedback/admin-feedback', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/api/feedback/admin-feedback')>()),
  getAdminFeedback: vi.fn(),
  setAdminFeedbackHidden: vi.fn(),
  deleteAdminFeedbackAnswer: vi.fn(),
}))
const toasts = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }))
vi.mock('sonner', () => ({ toast: toasts }))

const load = vi.mocked(getAdminFeedback)
const hide = vi.mocked(setAdminFeedbackHidden)
const remove = vi.mocked(deleteAdminFeedbackAnswer)

function answer(overrides: Partial<AdminFeedbackAnswer> = {}): AdminFeedbackAnswer {
  return {
    id: 'a-1',
    roundNumber: 1,
    offerKind: 'CAMP',
    offerId: 'camp-1',
    offerTitle: 'Tabăra de vară',
    clubId: 'club-1',
    clubName: 'Club Delfinii',
    parentId: 'p-1',
    parentName: 'Ioana Pop',
    score: 2,
    likedText: 'Bazinul',
    changeText: 'Mâncarea',
    valueText: null,
    wouldRecommend: 'NO',
    createdAt: '2026-12-15T10:00:00Z',
    hiddenAt: null,
    hiddenByName: null,
    ...overrides,
  }
}

function renderPage() {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  })
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter>
        <AdminFeedbackPage />
      </MemoryRouter>
    </QueryClientProvider>,
  )
}

beforeEach(() => {
  load.mockReset()
  hide.mockReset()
  remove.mockReset()
  toasts.success.mockReset()
  toasts.error.mockReset()
})

test('filters map to the RPC arguments', () => {
  expect(feedbackFilters('all', 'all', '  ')).toEqual({
    query: undefined,
    offerKind: null,
    hiddenOnly: false,
    maxScore: null,
  })
  expect(feedbackFilters('COURSE', 'low', ' pop ')).toEqual({
    query: 'pop',
    offerKind: 'COURSE',
    hiddenOnly: false,
    maxScore: 2,
  })
  expect(feedbackFilters('CAMP', 'hidden', '').hiddenOnly).toBe(true)
})

test('questions follow the form of the offer', () => {
  expect(feedbackQuestions(answer()).map((row) => row.text)).toEqual(['Bazinul', 'Mâncarea', 'Nu'])
  expect(
    feedbackQuestions(answer({ offerKind: 'COURSE', likedText: null, valueText: 'Concursuri', wouldRecommend: null })),
  ).toEqual([
    { label: 'Ce ar schimba în bine', text: 'Mâncarea' },
    { label: 'Cum am adăuga mai multă valoare', text: 'Concursuri' },
  ])
})

test('lists answers compactly and opens the details with links', async () => {
  load.mockResolvedValue([answer(), answer({ id: 'a-2', offerKind: 'COURSE', offerTitle: 'Curs de înot', roundNumber: 3, score: 5 })])
  renderPage()
  const list = await screen.findByRole('list', { name: 'Păreri primite' })
  expect(within(list).getAllByRole('listitem')).toHaveLength(2)
  expect(screen.getByLabelText('Nota 2 din 5')).toBeInTheDocument()
  expect(screen.getByText(/Curs · runda 3/)).toBeInTheDocument()
  expect(screen.queryByRole('button', { name: /Ascunde/ })).not.toBeInTheDocument()
  const toggle = within(list).getAllByRole('button', { expanded: false })[0]
  await userEvent.click(toggle)
  expect(toggle).toHaveAttribute('aria-expanded', 'true')
  expect(screen.getByText('Ce a fost cel mai bine')).toBeInTheDocument()
  expect(screen.getByRole('link', { name: 'Tabăra de vară' })).toHaveAttribute('href', '/admin/camps/camp-1/edit')
  expect(screen.getByRole('link', { name: 'Club Delfinii' })).toHaveAttribute('href', '/admin/clubs/club-1/edit')
  expect(screen.getByRole('link', { name: 'Ioana Pop' })).toHaveAttribute('href', '/admin/users/p-1/edit')
  expect(load).toHaveBeenCalledWith({ query: undefined, offerKind: null, hiddenOnly: false, maxScore: null }, null)
})

test('hides and shows again', async () => {
  load.mockResolvedValue([answer(), answer({ id: 'a-2', hiddenAt: '2026-12-15T11:00:00Z', hiddenByName: 'Admin Unu' })])
  hide.mockResolvedValue()
  renderPage()
  await screen.findByRole('list', { name: 'Păreri primite' })
  expect(screen.getByText('Ascunsă')).toBeInTheDocument()
  for (const toggle of within(screen.getByRole('list', { name: 'Păreri primite' })).getAllByRole('button', { expanded: false })) await userEvent.click(toggle)
  expect(screen.getByText(/Ascunsă 15 dec\.? 2026 de Admin Unu/)).toBeInTheDocument()
  await userEvent.click(screen.getByRole('button', { name: 'Ascunde' }))
  await waitFor(() => expect(hide).toHaveBeenCalledWith('a-1', true))
  expect(toasts.success).toHaveBeenCalledWith('Părerea a fost ascunsă.')
  await userEvent.click(screen.getByRole('button', { name: 'Afișează din nou' }))
  await waitFor(() => expect(hide).toHaveBeenCalledWith('a-2', false))
  await waitFor(() => expect(load.mock.calls.length).toBeGreaterThanOrEqual(3))
})

test('delete asks first, has a distinct cancel, and reports errors', async () => {
  load.mockResolvedValue([answer()])
  remove.mockRejectedValueOnce(new Error('Nu am putut șterge părerea.')).mockResolvedValueOnce()
  renderPage()
  await userEvent.click(within(await screen.findByRole('list', { name: 'Păreri primite' })).getAllByRole('button', { expanded: false })[0])
  await userEvent.click(screen.getByRole('button', { name: 'Șterge' }))
  expect(remove).not.toHaveBeenCalled()
  expect(screen.getByRole('button', { name: 'Anulează' })).toBeInTheDocument()
  await userEvent.click(screen.getByRole('button', { name: 'Șterge părerea' }))
  await waitFor(() => expect(toasts.error).toHaveBeenCalledWith('Nu am putut șterge părerea.'))
  await userEvent.click(screen.getByRole('button', { name: 'Șterge părerea' }))
  await waitFor(() => expect(toasts.success).toHaveBeenCalledWith('Părerea a fost ștearsă.'))
  expect(remove).toHaveBeenCalledWith('a-1')
  await waitFor(() => expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument())
})

test('the delete dialog names the answer it was opened for until it closes', async () => {
  load.mockResolvedValue([answer()])
  renderPage()
  await userEvent.click(within(await screen.findByRole('list', { name: 'Păreri primite' })).getAllByRole('button', { expanded: false })[0])
  await userEvent.click(screen.getByRole('button', { name: 'Șterge' }))
  expect(screen.getByRole('alertdialog')).toHaveTextContent('Părerea lui Ioana Pop despre Tabăra de vară')
  await userEvent.click(screen.getByRole('button', { name: 'Anulează' }))
  await waitFor(() => expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument())
  expect(remove).not.toHaveBeenCalled()
})

test('filters and search reload the list', async () => {
  load.mockResolvedValue([])
  renderPage()
  expect(await screen.findByText('Nicio părere primită încă.')).toBeInTheDocument()
  await userEvent.type(screen.getByRole('searchbox', { name: /Caută părerile/ }), 'pop')
  await waitFor(() =>
    expect(load).toHaveBeenLastCalledWith({ query: 'pop', offerKind: null, hiddenOnly: false, maxScore: null }, null),
  )
  expect(await screen.findByText('Nicio părere pentru aceste filtre.')).toBeInTheDocument()
})

test('loads older pages and shows errors with retry', async () => {
  const page = Array.from({ length: ADMIN_FEEDBACK_PAGE_SIZE }, (_, i) =>
    answer({ id: `a-${i}`, createdAt: `2026-12-15T10:${String(i).padStart(2, '0')}:00Z` }),
  )
  load.mockResolvedValueOnce(page).mockResolvedValueOnce([answer({ id: 'old' })])
  const { unmount } = renderPage()
  await userEvent.click(await screen.findByRole('button', { name: 'Mai vechi' }))
  await waitFor(() =>
    expect(load).toHaveBeenLastCalledWith(expect.anything(), { createdAt: page[page.length - 1].createdAt, id: page[page.length - 1].id }),
  )
  unmount()
  load.mockReset()
  load.mockRejectedValueOnce(new Error('x')).mockResolvedValueOnce([])
  renderPage()
  expect(await screen.findByText('Nu am putut încărca părerile.')).toBeInTheDocument()
  await userEvent.click(screen.getByRole('button', { name: 'Reîncearcă' }))
  await waitFor(() => expect(load).toHaveBeenCalledTimes(2))
})

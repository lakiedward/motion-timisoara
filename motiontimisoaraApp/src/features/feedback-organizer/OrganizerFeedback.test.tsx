import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { beforeEach, expect, test, vi } from 'vitest'

import {
  getOfferFeedback,
  getOfferFeedbackSummary,
  markOfferFeedbackSeen,
  setOfferFeedbackHidden,
  type OfferFeedback,
  type OfferFeedbackAnswer,
  type OfferFeedbackSummary,
} from '@/api/feedback/organizer'
import FeedbackDashboardRow from './FeedbackDashboardRow'
import FeedbackNavBadge from './FeedbackNavBadge'
import OfferFeedbackPage from './OfferFeedbackPage'
import OrganizerFeedbackPage from './OrganizerFeedbackPage'

vi.mock('@/api/feedback/organizer', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/api/feedback/organizer')>()),
  getOfferFeedbackSummary: vi.fn(),
  getOfferFeedback: vi.fn(),
  markOfferFeedbackSeen: vi.fn(),
  setOfferFeedbackHidden: vi.fn(),
}))
const toasts = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }))
vi.mock('sonner', () => ({ toast: toasts }))

const loadSummary = vi.mocked(getOfferFeedbackSummary)
const loadOffer = vi.mocked(getOfferFeedback)
const markSeen = vi.mocked(markOfferFeedbackSeen)
const hide = vi.mocked(setOfferFeedbackHidden)

function offer(overrides: Partial<OfferFeedbackSummary> = {}): OfferFeedbackSummary {
  return {
    offerKind: 'CAMP',
    offerId: 'camp-1',
    offerTitle: 'Tabăra de vară',
    answerCount: 3,
    averageScore: 4.33,
    newCount: 2,
    lastAnswerAt: '2026-12-15T10:00:00Z',
    ...overrides,
  }
}

function answer(overrides: Partial<OfferFeedbackAnswer> = {}): OfferFeedbackAnswer {
  return {
    id: 'a-1',
    offerKind: 'CAMP',
    roundNumber: 1,
    parentName: 'Ioana Pop',
    score: 5,
    likedText: 'Bazinul',
    changeText: null,
    valueText: null,
    wouldRecommend: 'YES',
    createdAt: '2026-12-15T10:00:00Z',
    hiddenAt: null,
    ...overrides,
  }
}

function feedback(overrides: Partial<OfferFeedback> = {}): OfferFeedback {
  return {
    answers: [answer()],
    canModerate: true,
    answerCount: 1,
    averageScore: 5,
    rounds: [{ roundNumber: 1, answerCount: 1, averageScore: 5 }],
    ...overrides,
  }
}

function renderAt(path: string) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  })
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[path]}>
        <Routes>
          <Route path="/club/pareri" element={<OrganizerFeedbackPage baza="/club/pareri" />} />
          <Route
            path="/club/pareri/:kind/:id"
            element={<OfferFeedbackPage baza="/club/pareri" />}
          />
          <Route
            path="/club"
            element={
              <ul>
                <FeedbackDashboardRow to="/club/pareri" testId="club-stat-pareri" />
                <li>
                  Păreri
                  <FeedbackNavBadge />
                </li>
              </ul>
            }
          />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  )
}

beforeEach(() => {
  vi.clearAllMocks()
  loadSummary.mockResolvedValue([offer()])
  loadOffer.mockResolvedValue(feedback())
  markSeen.mockResolvedValue()
  hide.mockResolvedValue()
})

test('the list shows each offer with its new answers and links to its page', async () => {
  loadSummary.mockResolvedValue([
    offer(),
    offer({
      offerKind: 'COURSE',
      offerId: 'course-1',
      offerTitle: 'Curs de înot',
      answerCount: 1,
      averageScore: 4,
      newCount: 0,
    }),
  ])
  renderAt('/club/pareri')
  const list = await screen.findByRole('list', { name: 'Oferte cu păreri' })
  const links = within(list).getAllByRole('link')
  expect(links[0]).toHaveAttribute('href', '/club/pareri/tabara/camp-1')
  expect(links[0]).toHaveTextContent('Tabăra de vară')
  expect(links[0]).toHaveTextContent('2 noi')
  expect(within(links[0]).getByLabelText('Media 4,3 din 5')).toBeInTheDocument()
  expect(links[1]).toHaveAttribute('href', '/club/pareri/curs/course-1')
  expect(links[1]).toHaveTextContent('Curs · 1 părere')
  expect(links[1]).not.toHaveTextContent('noi')
})

test('the list explains when no answer has arrived', async () => {
  loadSummary.mockResolvedValue([])
  renderAt('/club/pareri')
  expect(await screen.findByText('Nicio părere primită încă.')).toBeInTheDocument()
})

test('the dashboard row and the menu badge show the new answers', async () => {
  loadSummary.mockResolvedValue([offer({ newCount: 2 }), offer({ offerId: 'camp-2', newCount: 1 })])
  renderAt('/club')
  expect(await screen.findByRole('link', { name: 'Păreri, 3 noi' })).toHaveAttribute(
    'href',
    '/club/pareri',
  )
  expect(screen.getByText('3 noi de la părinți')).toBeInTheDocument()
  expect(screen.getByText(', 3 noi')).toHaveClass('sr-only')
})

test('without new answers the badge is gone', async () => {
  loadSummary.mockResolvedValue([offer({ newCount: 0 })])
  renderAt('/club')
  expect(await screen.findByText('Nicio părere nouă')).toBeInTheDocument()
  expect(screen.queryByText(/noi/)).not.toBeInTheDocument()
})

test('opening an offer shows its answers and marks them as seen once', async () => {
  renderAt('/club/pareri/tabara/camp-1')
  expect(await screen.findByRole('heading', { name: 'Tabăra de vară' })).toBeInTheDocument()
  expect(await screen.findByText('Ioana Pop')).toBeInTheDocument()
  expect(loadOffer).toHaveBeenCalledWith('CAMP', 'camp-1')
  await waitFor(() => expect(markSeen).toHaveBeenCalledWith('CAMP', 'camp-1'))
  await waitFor(() => expect(loadSummary.mock.calls.length).toBeGreaterThan(1))
  expect(markSeen).toHaveBeenCalledTimes(1)
  await userEvent.click(screen.getByRole('button', { name: /Ioana Pop/ }))
  expect(screen.getByText('Ce a fost cel mai bine')).toBeInTheDocument()
  expect(screen.getAllByText('Bazinul')).toHaveLength(2)
  expect(screen.getByText('Da')).toBeInTheDocument()
})

test('the owner hides an answer and can show hidden answers again', async () => {
  loadOffer.mockResolvedValue(
    feedback({
      answers: [
        answer(),
        answer({ id: 'a-2', parentName: 'Mihai Ionescu', hiddenAt: '2026-12-15T11:00:00Z' }),
      ],
    }),
  )
  renderAt('/club/pareri/tabara/camp-1')
  await screen.findByText('Ioana Pop')
  expect(screen.queryByText('Mihai Ionescu')).not.toBeInTheDocument()
  await userEvent.click(screen.getByRole('button', { name: 'Arată părerile ascunse (1)' }))
  expect(screen.getByText('Mihai Ionescu')).toBeInTheDocument()
  await userEvent.click(screen.getByRole('button', { name: /Ioana Pop/ }))
  await userEvent.click(screen.getByRole('button', { name: 'Ascunde' }))
  await waitFor(() => expect(hide).toHaveBeenCalledWith('a-1', true))
  expect(toasts.success).toHaveBeenCalledWith('Părerea a fost ascunsă.')
})

test('an assigned coach reads answers without moderation', async () => {
  loadOffer.mockResolvedValue(feedback({ canModerate: false }))
  renderAt('/club/pareri/tabara/camp-1')
  await userEvent.click(await screen.findByRole('button', { name: /Ioana Pop/ }))
  expect(screen.queryByRole('button', { name: 'Ascunde' })).not.toBeInTheDocument()
})

test('a course shows the average of each round', async () => {
  loadSummary.mockResolvedValue([])
  loadOffer.mockResolvedValue(
    feedback({
      answers: [answer({ offerKind: 'COURSE', roundNumber: 2 })],
      answerCount: 3,
      averageScore: 4.5,
      rounds: [
        { roundNumber: 2, answerCount: 1, averageScore: 5 },
        { roundNumber: 1, answerCount: 2, averageScore: 4 },
      ],
    }),
  )
  renderAt('/club/pareri/curs/course-1')
  expect(await screen.findByRole('heading', { name: 'Păreri despre curs' })).toBeInTheDocument()
  const rounds = await screen.findByRole('list', { name: 'Media pe runde' })
  expect(rounds).toHaveTextContent('Runda 2: 5,0 · 1 părere')
  expect(rounds).toHaveTextContent('Runda 1: 4,0 · 2 păreri')
})

test('a forbidden offer shows the error and an unknown kind shows a missing page', async () => {
  loadOffer.mockRejectedValue(new Error('Nu ai acces la părerile acestei oferte.'))
  const { unmount } = renderAt('/club/pareri/tabara/camp-9')
  expect(await screen.findByText('Nu ai acces la părerile acestei oferte.')).toBeInTheDocument()
  expect(markSeen).not.toHaveBeenCalled()
  unmount()
  renderAt('/club/pareri/activitate/x')
  expect(screen.getByText('Pagina nu există.')).toBeInTheDocument()
  expect(loadOffer).toHaveBeenCalledTimes(1)
})

test('a long offer shows the ten newest answers, then all on request', async () => {
  loadOffer.mockResolvedValue(
    feedback({
      answers: Array.from({ length: 12 }, (_, i) =>
        answer({ id: `a-${i}`, parentName: `Părinte ${i}` }),
      ),
    }),
  )
  renderAt('/club/pareri/tabara/camp-1')
  const list = await screen.findByRole('list', { name: 'Păreri primite' })
  expect(within(list).getAllByRole('listitem')).toHaveLength(10)
  expect(screen.queryByText('Părinte 10')).not.toBeInTheDocument()
  await userEvent.click(screen.getByRole('button', { name: 'Vezi toate (12)' }))
  expect(within(list).getAllByRole('listitem')).toHaveLength(12)
  expect(screen.queryByRole('button', { name: /Vezi toate/ })).not.toBeInTheDocument()
})

test('an assigned coach reads the answer without the parent name', async () => {
  loadOffer.mockResolvedValue(
    feedback({ answers: [answer({ parentName: null })], canModerate: false }),
  )
  renderAt('/club/pareri/tabara/camp-1')
  expect(await screen.findByRole('button', { name: /Părinte.*Bazinul/ })).toBeInTheDocument()
  expect(screen.getByText(/Numele părinților nu sunt afișate\./)).toBeInTheDocument()
})

test('the organizer sees no note about hidden names', async () => {
  renderAt('/club/pareri/tabara/camp-1')
  expect(await screen.findByText('Ioana Pop')).toBeInTheDocument()
  expect(screen.queryByText(/Numele părinților/)).not.toBeInTheDocument()
})

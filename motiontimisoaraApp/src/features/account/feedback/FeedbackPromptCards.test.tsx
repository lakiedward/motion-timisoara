import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { MemoryRouter } from 'react-router-dom'
import { beforeEach, expect, test, vi } from 'vitest'

import {
  dismissFeedbackRound,
  getMyOpenFeedbackRounds,
  type FeedbackRound,
} from '@/api/feedback/parent'
import { FeedbackPromptCards } from './FeedbackPromptCards'

vi.mock('@/api/feedback/parent', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/api/feedback/parent')>()),
  getMyOpenFeedbackRounds: vi.fn(),
  dismissFeedbackRound: vi.fn(),
}))
vi.mock('sonner', () => ({ toast: { error: vi.fn() } }))

const list = vi.mocked(getMyOpenFeedbackRounds)
const dismiss = vi.mocked(dismissFeedbackRound)

const camp: FeedbackRound = {
  roundId: '11111111-1111-4111-8111-111111111111',
  offerKind: 'CAMP',
  offerId: 'c1',
  offerTitle: 'Tabăra de vară',
  roundNumber: 1,
  opensAt: '2026-12-10T22:00:00Z',
  closesAt: '2026-12-24T22:00:00Z',
  childNames: ['Ana', 'Bogdan'],
}
const course: FeedbackRound = {
  ...camp,
  roundId: '22222222-2222-4222-8222-222222222222',
  offerKind: 'COURSE',
  offerTitle: 'Înot copii',
  childNames: ['Ana'],
}

function renderCards() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } })
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter>
        <FeedbackPromptCards />
      </MemoryRouter>
    </QueryClientProvider>,
  )
}

beforeEach(() => {
  vi.resetAllMocks()
})

test('no open rounds renders nothing', async () => {
  list.mockResolvedValue([])
  const { container } = renderCards()
  await waitFor(() => expect(list).toHaveBeenCalled())
  await waitFor(() => expect(container).toBeEmptyDOMElement())
})

test('one compact card per open round with the form link, children and last day', async () => {
  list.mockResolvedValue([camp, course])
  renderCards()
  expect(
    await screen.findByRole('heading', { name: 'Cum a fost tabăra Tabăra de vară?' }),
  ).toBeInTheDocument()
  expect(screen.getByRole('heading', { name: 'Cum merge cursul Înot copii?' })).toBeInTheDocument()
  expect(screen.getByText('Pentru Ana, Bogdan · până pe 24.12')).toBeInTheDocument()
  const links = screen.getAllByRole('link', { name: 'Spune-ne părerea' })
  expect(links.map((link) => link.getAttribute('href'))).toEqual([
    `/account/pareri/${camp.roundId}`,
    `/account/pareri/${course.roundId}`,
  ])
})

test('"Nu acum" dismisses only that round and hides its card', async () => {
  list.mockResolvedValueOnce([camp, course]).mockResolvedValue([course])
  dismiss.mockResolvedValue(undefined)
  renderCards()
  fireEvent.click(
    await screen.findByRole('button', { name: 'Nu acum: Cum a fost tabăra Tabăra de vară?' }),
  )
  await waitFor(() => expect(dismiss).toHaveBeenCalledWith(camp.roundId, expect.anything()))
  await waitFor(() =>
    expect(screen.queryByRole('heading', { name: 'Cum a fost tabăra Tabăra de vară?' })).toBeNull(),
  )
  expect(screen.getByRole('heading', { name: 'Cum merge cursul Înot copii?' })).toBeInTheDocument()
})

test('a failed read shows an error with retry, not an empty dashboard', async () => {
  list.mockRejectedValueOnce(new Error('offline')).mockResolvedValue([camp])
  renderCards()
  expect(await screen.findByRole('alert')).toHaveTextContent(
    'Nu am putut încărca cererile de păreri.',
  )
  fireEvent.click(screen.getByRole('button', { name: 'Reîncearcă: cererile de păreri' }))
  expect(
    await screen.findByRole('heading', { name: 'Cum a fost tabăra Tabăra de vară?' }),
  ).toBeInTheDocument()
})

test('a non-parent account sees no card and no error', async () => {
  list.mockRejectedValue({ hint: 'feedback_parent_only' })
  const { container } = renderCards()
  await waitFor(() => expect(list).toHaveBeenCalled())
  await waitFor(() => expect(container).toBeEmptyDOMElement())
})

import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { beforeEach, expect, test, vi } from 'vitest'

import {
  FeedbackError,
  getMyFeedbackRoundState,
  getMyOpenFeedbackRounds,
  submitFeedbackAnswer,
  type FeedbackRound,
} from '@/api/feedback/parent'
import FeedbackFormPage from './FeedbackFormPage'

vi.mock('@/api/feedback/parent', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/api/feedback/parent')>()),
  getMyOpenFeedbackRounds: vi.fn(),
  getMyFeedbackRoundState: vi.fn(),
  submitFeedbackAnswer: vi.fn(),
}))

const list = vi.mocked(getMyOpenFeedbackRounds)
const roundState = vi.mocked(getMyFeedbackRoundState)
const submit = vi.mocked(submitFeedbackAnswer)

const camp: FeedbackRound = {
  roundId: '11111111-1111-4111-8111-111111111111',
  offerKind: 'CAMP',
  offerId: 'c1',
  offerTitle: 'Tabăra de vară',
  roundNumber: 1,
  opensAt: '2026-12-10T22:00:00Z',
  closesAt: '2026-12-24T22:00:00Z',
  childNames: ['Ana'],
}
const course: FeedbackRound = {
  ...camp,
  roundId: '22222222-2222-4222-8222-222222222222',
  offerKind: 'COURSE',
  offerTitle: 'Înot copii',
}

function renderPage(roundId: string) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } })
  render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[`/account/pareri/${roundId}`]}>
        <Routes>
          <Route path="/account/pareri/:roundId" element={<FeedbackFormPage />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  )
  return client
}

beforeEach(() => {
  vi.resetAllMocks()
  list.mockResolvedValue([camp, course])
  roundState.mockResolvedValue('closed')
})

test('camp form asks exactly the camp questions, with privacy and child-data notes', async () => {
  renderPage(camp.roundId)
  expect(
    await screen.findByRole('heading', { level: 1, name: 'Cum a fost tabăra Tabăra de vară?' }),
  ).toBeInTheDocument()
  expect(
    screen.getByRole('group', { name: /Cât de mulțumit ești de tabără\?/ }),
  ).toBeInTheDocument()
  expect(screen.getByLabelText('Ce a fost cel mai bine?')).toBeInTheDocument()
  expect(screen.getByLabelText('Ce ai schimba?')).toBeInTheDocument()
  expect(screen.queryByLabelText(/adăuga mai multă valoare/)).toBeNull()
  expect(
    screen.getByRole('radiogroup', { name: 'Ai recomanda tabăra unui prieten?' }),
  ).toBeInTheDocument()
  expect(screen.getByRole('radio', { name: 'Nu știu' })).toBeInTheDocument()
  expect(
    screen.getByText('Nu scrie numele copilului sau date despre sănătate.'),
  ).toBeInTheDocument()
  expect(
    screen.getByText(
      'Organizatorul vede numele tău lângă răspuns, ca să te poată contacta. Îl văd și administratorii. Ceilalți antrenori ai cursului sau ai taberei văd răspunsul fără nume. Îl păstrăm 24 de luni, sau mai puțin dacă îți ștergi contul.',
    ),
  ).toBeInTheDocument()
})

test('course form asks the course questions and no recommendation', async () => {
  renderPage(course.roundId)
  expect(
    await screen.findByRole('group', { name: /Cum merge cursul pentru copilul tău\?/ }),
  ).toBeInTheDocument()
  expect(screen.getByLabelText('Ce ai schimba în bine la acest curs?')).toBeInTheDocument()
  expect(
    screen.getByLabelText(
      'Cum am putea adăuga mai multă valoare (pentru tine sau pentru antrenor)?',
    ),
  ).toBeInTheDocument()
  expect(screen.queryByLabelText('Ce a fost cel mai bine?')).toBeNull()
  expect(screen.queryByRole('radiogroup', { name: /recomanda/ })).toBeNull()
})

test('score is required before sending', async () => {
  renderPage(camp.roundId)
  fireEvent.click(await screen.findByRole('button', { name: 'Trimite părerea' }))
  expect(await screen.findByText('Alege o notă de la 1 la 5.')).toBeInTheDocument()
  expect(submit).not.toHaveBeenCalled()
})

test('texts stop at 500 characters and show a counter', async () => {
  renderPage(course.roundId)
  const field = await screen.findByLabelText('Ce ai schimba în bine la acest curs?')
  expect(field).toHaveAttribute('maxLength', '500')
  fireEvent.change(field, { target: { value: 'a'.repeat(520) } })
  expect(field).toHaveValue('a'.repeat(500))
  expect(screen.getByText('500/500')).toBeInTheDocument()
})

test('a camp answer is sent and the thank-you state replaces the form', async () => {
  submit.mockResolvedValue('answer-1')
  const client = renderPage(camp.roundId)
  fireEvent.click(await screen.findByRole('radio', { name: '4 stele' }))
  fireEvent.change(screen.getByLabelText('Ce a fost cel mai bine?'), {
    target: { value: 'Excursia' },
  })
  fireEvent.click(screen.getByRole('radio', { name: 'Da' }))
  list.mockResolvedValue([course])
  fireEvent.click(screen.getByRole('button', { name: 'Trimite părerea' }))
  expect(
    await screen.findByRole('heading', { name: 'Mulțumim pentru părere!' }),
  ).toBeInTheDocument()
  expect(submit.mock.calls[0][0]).toEqual({
    roundId: camp.roundId,
    offerKind: 'CAMP',
    score: 4,
    likedText: 'Excursia',
    changeText: '',
    valueText: '',
    wouldRecommend: 'YES',
  })
  await waitFor(() =>
    expect(
      client.getQueryData<FeedbackRound[]>(['feedback-rounds'])?.map((r) => r.roundId),
    ).toEqual([course.roundId]),
  )
})

test('a course answer never sends a recommendation', async () => {
  submit.mockResolvedValue('answer-2')
  renderPage(course.roundId)
  fireEvent.click(await screen.findByRole('radio', { name: '2 stele' }))
  fireEvent.click(screen.getByRole('button', { name: 'Trimite părerea' }))
  await screen.findByRole('heading', { name: 'Mulțumim pentru părere!' })
  expect(submit.mock.calls[0][0]).toMatchObject({
    offerKind: 'COURSE',
    score: 2,
    wouldRecommend: null,
  })
})

test('an answer already sent from another device shows the thank-you state', async () => {
  submit.mockRejectedValue(new FeedbackError('feedback_already_sent'))
  renderPage(camp.roundId)
  fireEvent.click(await screen.findByRole('radio', { name: '5 stele' }))
  fireEvent.click(screen.getByRole('button', { name: 'Trimite părerea' }))
  expect(
    await screen.findByRole('heading', { name: 'Ai trimis deja părerea. Mulțumim!' }),
  ).toBeInTheDocument()
})

test('a round that closed meanwhile shows the closed message', async () => {
  submit.mockRejectedValue(new FeedbackError('feedback_closed'))
  renderPage(camp.roundId)
  fireEvent.click(await screen.findByRole('radio', { name: '3 stele' }))
  fireEvent.click(screen.getByRole('button', { name: 'Trimite părerea' }))
  expect(
    await screen.findByRole('heading', { name: 'Formularul nu mai este disponibil' }),
  ).toBeInTheDocument()
  expect(screen.getByText('Formularul de păreri s-a închis.')).toBeInTheDocument()
})

test('a network failure keeps the form and shows the message', async () => {
  submit.mockRejectedValue(new FeedbackError('unknown'))
  renderPage(camp.roundId)
  fireEvent.click(await screen.findByRole('radio', { name: '3 stele' }))
  fireEvent.click(screen.getByRole('button', { name: 'Trimite părerea' }))
  expect(await screen.findByRole('alert')).toHaveTextContent(
    'Nu am putut trimite părerea. Verifică internetul și încearcă din nou.',
  )
  expect(screen.getByRole('button', { name: 'Trimite părerea' })).toBeEnabled()
})

test('opening an answered round from an old push shows the thank-you state', async () => {
  list.mockResolvedValue([])
  roundState.mockResolvedValue('answered')
  renderPage(camp.roundId)
  expect(
    await screen.findByRole('heading', { name: 'Ai trimis deja părerea. Mulțumim!' }),
  ).toBeInTheDocument()
  expect(roundState).toHaveBeenCalledWith(camp.roundId)
})

test.each([
  ['closed', 'Formularul nu mai este disponibil', 'Formularul de păreri s-a închis.'],
  ['not_open', 'Formularul nu este încă deschis', 'Formularul de păreri nu este încă deschis.'],
  [
    'not_enrolled',
    'Formularul nu mai este disponibil',
    'Nu mai ai o înscriere activă la această ofertă.',
  ],
  [
    'dismissed',
    'Formularul nu mai este disponibil',
    'Ai ascuns această cerere de părere din panou.',
  ],
] as const)(
  'a round opened by link in state %s says why it is unavailable',
  async (state, title, text) => {
    list.mockResolvedValue([])
    roundState.mockResolvedValue(state)
    renderPage(camp.roundId)
    expect(await screen.findByRole('heading', { name: title })).toBeInTheDocument()
    expect(screen.getByText(text)).toBeInTheDocument()
  },
)

test('a round of another parent asks the server and shows not found or no access', async () => {
  list.mockResolvedValue([])
  roundState.mockRejectedValue(new FeedbackError('feedback_round_not_found'))
  renderPage(course.roundId)
  expect(
    await screen.findByRole('heading', { name: 'Formularul nu există sau nu ai acces' }),
  ).toBeInTheDocument()
  expect(roundState).toHaveBeenCalledTimes(1)
  expect(roundState).toHaveBeenCalledWith(course.roundId)
})

test('a link that is not a round id shows not found without asking the server', async () => {
  renderPage('abc')
  expect(
    await screen.findByRole('heading', { name: 'Formularul nu există sau nu ai acces' }),
  ).toBeInTheDocument()
  expect(roundState).not.toHaveBeenCalled()
})

test('a failed state read shows retry and then the real state', async () => {
  list.mockResolvedValue([])
  roundState.mockRejectedValueOnce(new Error('offline'))
  roundState.mockRejectedValueOnce(new Error('offline'))
  roundState.mockResolvedValue('answered')
  renderPage(camp.roundId)
  fireEvent.click(await screen.findByRole('button', { name: 'Reîncearcă' }, { timeout: 3000 }))
  expect(
    await screen.findByRole('heading', { name: 'Ai trimis deja părerea. Mulțumim!' }),
  ).toBeInTheDocument()
})

test('a failed read shows the error branch with retry', async () => {
  list.mockRejectedValueOnce(new Error('offline')).mockResolvedValue([camp])
  renderPage(camp.roundId)
  fireEvent.click(await screen.findByRole('button', { name: 'Reîncearcă' }))
  expect(
    await screen.findByRole('heading', { name: 'Cum a fost tabăra Tabăra de vară?' }),
  ).toBeInTheDocument()
})

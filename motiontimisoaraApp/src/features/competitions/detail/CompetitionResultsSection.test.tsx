import { onlineManager, QueryClient, QueryClientProvider, useQuery } from '@tanstack/react-query'
import { act, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'

import type { CompetitionOffers } from '@/api/competition/competition-offers'
import { supabase } from '@/lib/supabase'
import { CompetitionResultsSection } from './CompetitionResultsSection'

vi.mock('@/lib/supabase', () => ({ supabase: { rpc: vi.fn(), from: vi.fn() } }))

const publications = vi.fn()
const categories = vi.fn()
function Section() {
  const offers = useQuery<CompetitionOffers>({ queryKey: ['offers'], queryFn: categories })
  return <CompetitionResultsSection competitionId="k1" offers={offers} />
}
const results = (data: object[]) =>
  vi.mocked(supabase.rpc).mockResolvedValue({ data, error: null } as never)

function show(retry: number | false = false) {
  render(
    <QueryClientProvider
      client={new QueryClient({ defaultOptions: { queries: { retry, retryDelay: 1 } } })}
    >
      <Section />
    </QueryClientProvider>,
  )
}

beforeEach(() => {
  vi.clearAllMocks()
  results([])
  categories
    .mockReset()
    .mockResolvedValue({ routes: [], categories: [{ id: 'c1', name: 'Copii' }] })
  publications.mockResolvedValue({ data: [], error: null })
  vi.mocked(supabase.from).mockReturnValue({
    select: () => ({ eq: () => ({ limit: publications }) }),
  } as never)
})

afterEach(() => onlineManager.setOnline(true))

test('a podium that was never published says so', async () => {
  show()
  expect(await screen.findByText('Podiumul nu a fost publicat încă.')).toBeInTheDocument()
})

test('a published podium without results does not claim it is unpublished', async () => {
  publications.mockResolvedValue({ data: [{ category_id: 'c1' }], error: null })
  show()
  expect(await screen.findByText('Momentan nu avem rezultate de afișat.')).toBeInTheDocument()
  expect(screen.queryByText(/nu a fost publicat/)).not.toBeInTheDocument()
})

test('published results are listed without a second request', async () => {
  results([{ category_id: 'c1', place: 1, participant_name: 'Ana' }])
  show()
  expect(await screen.findByText('Ana')).toBeInTheDocument()
  expect(supabase.from).not.toHaveBeenCalled()
})

test('an unknown publication state is an error with retry, not a guess', async () => {
  publications.mockResolvedValueOnce({ data: null, error: { message: 'offline' } })
  show()
  expect(await screen.findByRole('alert')).toHaveTextContent('Nu am putut încărca rezultatele.')
  await userEvent.click(screen.getByRole('button', { name: 'Reîncearcă' }))
  expect(await screen.findByText('Podiumul nu a fost publicat încă.')).toBeInTheDocument()
})

const winner = { category_id: 'c1', place: 1, participant_name: 'Ana' }

test('categories that cannot be read are an error, and only they are read again', async () => {
  results([winner])
  categories.mockRejectedValueOnce(new Error('500'))
  show()
  expect(await screen.findByRole('alert')).toHaveTextContent('Nu am putut încărca rezultatele.')
  expect(screen.queryByText(/Momentan|nu a fost publicat/)).not.toBeInTheDocument()
  await userEvent.click(screen.getByRole('button', { name: 'Reîncearcă' }))
  expect(await screen.findByText('Ana')).toBeInTheDocument()
  expect(categories).toHaveBeenCalledTimes(2)
  expect(supabase.rpc).toHaveBeenCalledTimes(1)
})

test('without a connection it says the reading failed, then shows the podium', async () => {
  results([winner])
  onlineManager.setOnline(false)
  show()
  expect(await screen.findByRole('alert')).toHaveTextContent('Nu am putut încărca rezultatele.')
  expect(screen.queryByText(/Momentan|nu a fost publicat/)).not.toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'Reîncearcă' })).toBeEnabled()
  act(() => onlineManager.setOnline(true))
  expect(await screen.findByText('Ana')).toBeInTheDocument()
})

test('the connection lost while the publication is read is not an unpublished podium', async () => {
  publications.mockImplementationOnce(async () => {
    onlineManager.setOnline(false)
    throw new Error('offline')
  })
  show(1)
  expect(await screen.findByRole('alert')).toHaveTextContent('Nu am putut încărca rezultatele.')
  expect(screen.queryByText(/nu a fost publicat/)).not.toBeInTheDocument()
  act(() => onlineManager.setOnline(true))
  expect(await screen.findByText('Podiumul nu a fost publicat încă.')).toBeInTheDocument()
})

test('it waits for the categories before saying anything', async () => {
  results([winner])
  categories.mockReturnValue(new Promise(() => undefined))
  show()
  expect(await screen.findByRole('status', { name: 'Se încarcă rezultatele' })).toBeInTheDocument()
  expect(screen.queryByText(/Momentan|nu a fost publicat/)).not.toBeInTheDocument()
})

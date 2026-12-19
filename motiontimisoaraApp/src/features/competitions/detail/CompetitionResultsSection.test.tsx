import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, expect, test, vi } from 'vitest'

import type { CompetitionCategory } from '@/api/competition/competition-offers'
import { supabase } from '@/lib/supabase'
import { CompetitionResultsSection } from './CompetitionResultsSection'

vi.mock('@/lib/supabase', () => ({ supabase: { rpc: vi.fn(), from: vi.fn() } }))

const publications = vi.fn()
const results = (data: object[]) =>
  vi.mocked(supabase.rpc).mockResolvedValue({ data, error: null } as never)

function show() {
  render(
    <QueryClientProvider
      client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
    >
      <CompetitionResultsSection
        competitionId="k1"
        categories={[{ id: 'c1', name: 'Copii' } as CompetitionCategory]}
        categoriesLoading={false}
      />
    </QueryClientProvider>,
  )
}

beforeEach(() => {
  vi.clearAllMocks()
  results([])
  publications.mockResolvedValue({ data: [], error: null })
  vi.mocked(supabase.from).mockReturnValue({
    select: () => ({ eq: () => ({ limit: publications }) }),
  } as never)
})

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

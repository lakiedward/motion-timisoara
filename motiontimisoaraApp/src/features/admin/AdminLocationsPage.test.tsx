import { render, screen } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { MemoryRouter } from 'react-router-dom'
import { expect, test, vi } from 'vitest'

import AdminLocationsPage from './AdminLocationsPage'

vi.mock('@/api/locations/admin-locations', () => ({ getAllLocationsAdmin: vi.fn(async () => []) }))
vi.mock('@/api/club', () => ({ setClubLocationActive: vi.fn() }))

test('căutarea spune că găsește și după regiune, țară și organizator', async () => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  render(
    <QueryClientProvider client={client}>
      <MemoryRouter>
        <AdminLocationsPage />
      </MemoryRouter>
    </QueryClientProvider>,
  )
  const search = await screen.findByLabelText(
    'Caută locații după nume, adresă, oraș, regiune, țară sau organizator',
  )
  expect(search).toHaveAttribute('placeholder', 'Locație, regiune, țară, organizator')
})

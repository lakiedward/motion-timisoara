import { render, screen } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { beforeEach, expect, test, vi } from 'vitest'

import { getMyClub } from '@/api/club'
import { RequireClubAccess } from '@/routes/guards'
import { useClubAs } from './club-acting'

const auth = vi.hoisted(() => ({ user: null as null | { id: string; role: string } }))

vi.mock('@/api/club', () => ({ getMyClub: vi.fn() }))
vi.mock('@/lib/auth-context', () => ({
  useAuth: () => ({ user: auth.user, loading: false, profileError: null, refresh: vi.fn() }),
}))

const myClub = vi.mocked(getMyClub)

function ClubPage() {
  return <p>Cursurile clubului, as={useClubAs() ?? 'nimic'}</p>
}

function renderClubPage() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={['/club/courses']}>
        <Routes>
          <Route element={<RequireClubAccess />}>
            <Route path="/club/courses" element={<ClubPage />} />
          </Route>
          <Route path="/coach" element={<p>Panou antrenor</p>} />
          <Route path="/" element={<p>Acasă</p>} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  )
}

beforeEach(() => {
  myClub.mockReset()
})

test('a club account opens club pages and sends no as to the backend', async () => {
  auth.user = { id: 'club-user', role: 'CLUB' }
  renderClubPage()
  expect(await screen.findByText('Cursurile clubului, as=nimic')).toBeInTheDocument()
  expect(myClub).not.toHaveBeenCalled()
})

test('a coach who owns a club opens club pages and acts as club', async () => {
  auth.user = { id: 'coach-1', role: 'COACH' }
  myClub.mockResolvedValue({ id: 'club-1', name: 'Triatlon Team' } as never)
  renderClubPage()
  expect(await screen.findByText('Cursurile clubului, as=club')).toBeInTheDocument()
})

test('a coach without a club is sent back to the coach panel', async () => {
  auth.user = { id: 'coach-2', role: 'COACH' }
  myClub.mockResolvedValue(null)
  renderClubPage()
  expect(await screen.findByText('Panou antrenor')).toBeInTheDocument()
  expect(screen.queryByText(/Cursurile clubului/)).not.toBeInTheDocument()
})

test('a coach whose club check fails gets a retry, not the club pages', async () => {
  auth.user = { id: 'coach-3', role: 'COACH' }
  myClub.mockRejectedValue(new Error('offline'))
  renderClubPage()
  expect(await screen.findByText('Nu am putut verifica clubul tău.')).toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'Reîncearcă' })).toBeInTheDocument()
})

test.each(['PARENT', 'ADMIN'])('a %s account does not get club pages', async (role) => {
  auth.user = { id: `${role}-1`, role }
  renderClubPage()
  expect(await screen.findByText('Acasă')).toBeInTheDocument()
  expect(myClub).not.toHaveBeenCalled()
})

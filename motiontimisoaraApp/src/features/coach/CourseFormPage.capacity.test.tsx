import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { toast } from 'sonner'
import { expect, test, vi } from 'vitest'

import { createCourse, getCourseById, getSelectableLocations, updateCourse } from '@/api/coach'
import { fetchSports } from '@/api/sports'
import CourseFormPage from './CourseFormPage'

vi.mock('@/api/course-packages', () => ({
  getCoursePackages: vi.fn().mockResolvedValue([]),
  saveCoursePackages: vi.fn().mockResolvedValue([]),
}))
vi.mock('@/api/coach', () => ({
  getSelectableLocations: vi.fn(),
  getCourseById: vi.fn(),
  createCourse: vi.fn(),
  setCourseActive: vi.fn(),
  updateCourse: vi.fn(),
  cursulAreInscrieri: vi.fn().mockResolvedValue(true),
}))
vi.mock('@/api/sports', () => ({ fetchSports: vi.fn() }))
vi.mock('@/api/offer-hero', () => ({
  schimbaPozaOferta: vi.fn(),
  renuntaLaOfertaFaraHero: vi.fn(),
}))
vi.mock('sonner', () => ({ toast: { error: vi.fn(), success: vi.fn() } }))

const LOC = 'b6d97609-d740-44aa-b930-fb222ffadb13'
const SPORT = '4c7a30c1-42a4-4bad-839c-f03d2b90e88a'

function renderForm(route: string) {
  vi.mocked(fetchSports).mockResolvedValue([{ id: SPORT, name: 'Înot' }] as never)
  vi.mocked(getSelectableLocations).mockResolvedValue([
    { id: LOC, name: 'Bazin', city: 'Timișoara' },
  ] as never)
  vi.mocked(getCourseById).mockResolvedValue({
    id: 'c1',
    name: 'Înot avansat',
    sport_id: SPORT,
    location_id: LOC,
    level: 'avansat',
    age_from: 9,
    age_to: 14,
    capacity: 14,
    price_per_session: 1200,
    description: 'Descriere salvată.',
    hero_photo_storage_path: 'c1/hero/a.jpg',
    currency: 'RON',
    recurrence_rule: JSON.stringify({ daySchedules: { '3': { start: '16:00', end: '17:00' } } }),
  } as never)
  render(
    <QueryClientProvider
      client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
    >
      <MemoryRouter initialEntries={['/coach/courses/' + route]}>
        <Routes>
          <Route path="/coach/courses/new" element={<CourseFormPage />} />
          <Route path="/coach/courses/:id/edit" element={<CourseFormPage />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  )
}

test('below the enrolled count the server message stays on capacity and the form is kept', async () => {
  const user = userEvent.setup()
  vi.mocked(updateCourse).mockRejectedValueOnce({
    code: '23514',
    hint: 'capacity_below_enrolled',
    details: '{"enrolled": 12}',
    message:
      'Sunt deja 12 înscriși, cu tot cu plățile în așteptare. Numărul total de locuri nu poate fi mai mic de 12.',
  })
  renderForm('c1/edit')
  const name = await screen.findByDisplayValue('Înot avansat')
  await user.type(name, ' nou')
  const capacity = screen.getByLabelText(/^Capacitate/)
  await user.clear(capacity)
  await user.type(capacity, '5')
  await user.click(screen.getByRole('button', { name: 'Salvează' }))
  await waitFor(() => expect(capacity).toHaveAccessibleDescription(/Sunt deja 12 înscriși/))
  expect(capacity).toHaveFocus()
  expect(capacity).toHaveValue(5)
  expect(name).toHaveValue('Înot avansat nou')
  expect(toast.error).not.toHaveBeenCalled()
})

test.each(['new', 'c1/edit'])('respinge capacitatea negativă la %s', async (route) => {
  const user = userEvent.setup()
  vi.clearAllMocks()
  renderForm(route)
  const field = await screen.findByLabelText(/^Capacitate/)
  if (route === 'c1/edit') await waitFor(() => expect(field).toHaveValue(14))
  await user.clear(field)
  await user.type(field, '-3')
  await user.click(screen.getByRole('button', { name: 'Salvează' }))
  expect(await screen.findByText('Capacitatea nu poate fi negativă.')).toBeVisible()
  expect(field).toHaveAccessibleDescription(/Capacitatea nu poate fi negativă/)
  expect(createCourse).not.toHaveBeenCalled()
  expect(updateCourse).not.toHaveBeenCalled()
  await user.clear(field)
  await waitFor(() => expect(field).toHaveAttribute('aria-invalid', 'false'))
  await user.type(field, '0')
  await user.click(screen.getByRole('button', { name: 'Salvează' }))
  expect(field).toHaveAttribute('aria-invalid', 'false')
})

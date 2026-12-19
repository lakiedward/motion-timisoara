import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { ReactNode } from 'react'
import { createMemoryRouter, RouterProvider } from 'react-router-dom'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { vi } from 'vitest'

import * as club from '@/api/club'
import * as coach from '@/api/coach'
import { getCursBnr } from '@/api/bnr-rate'
import { ClubActivityForm } from '@/features/club/activity-form/ClubActivityForm'
import ClubCourseFormPage from '@/features/club/ClubCourseFormPage'
import ActivityFormPage from '@/features/coach/ActivityFormPage'
import CourseFormPage from '@/features/coach/CourseFormPage'
import { pickSelectMenuValue } from '@/test/select-menu'

const ids = vi.hoisted(() => ({
  sport: '4c7a30c1-42a4-4bad-839c-f03d2b90e88a',
  otherSport: '5d8b41d2-53b5-4cbe-940d-a14e3ca1f99b',
  location: 'b6d97609-d740-44aa-b930-fb222ffadb13',
  coach: 'add649ab-2e81-49d6-952d-31417215b770',
}))

vi.mock('@/api/course-packages', () => ({
  getCoursePackages: vi.fn(async () => []),
  saveCoursePackages: vi.fn(async () => []),
}))
vi.mock('@/api/club', () => ({
  getMyClub: vi.fn(async () => ({ id: 'club-1' })),
  getClubRosterForSelect: vi.fn(async () => [{ user_id: ids.coach, name: 'Antrenor' }]),
  getClubSelectableLocations: vi.fn(async () => [{ id: ids.location, name: 'Bazin' }]),
  getClubCourseById: vi.fn(),
  getClubActivityById: vi.fn(),
  getClubActivityEnrollmentCounts: vi.fn(),
  updateClubCourse: vi.fn(),
  updateClubActivity: vi.fn(),
}))
vi.mock('@/api/coach', () => ({
  getSelectableLocations: vi.fn(async () => [{ id: ids.location, name: 'Bazin' }]),
  getCourseById: vi.fn(),
  getActivityById: vi.fn(),
  cursulAreInscrieri: vi.fn(),
  activitateaAreInscrieri: vi.fn(),
  updateCourse: vi.fn(),
  updateActivity: vi.fn(),
}))
vi.mock('@/api/sports', () => ({
  fetchSports: vi.fn(async () => [
    { id: ids.sport, name: 'Înot' },
    { id: ids.otherSport, name: 'Triatlon' },
  ]),
}))
vi.mock('@/api/bnr-rate', async () => {
  const real = await vi.importActual<typeof import('@/api/bnr-rate')>('@/api/bnr-rate')
  return { ...real, getCursBnr: vi.fn() }
})
vi.mock('sonner', () => ({ toast: { error: vi.fn(), success: vi.fn() } }))

const saved = {
  id: 'offer-1',
  club_id: 'club-1',
  coach_id: ids.coach,
  sport_id: ids.sport,
  location_id: ids.location,
  name: 'Oferta salvată',
  description: 'Descriere salvată.',
  currency: 'EUR',
  eur_ron_rate_micros: 5_000_000,
  price: 1000,
  price_per_session: 1000,
  activity_date: '2027-07-10',
  start_time: '09:00:00',
  end_time: '11:00:00',
  recurrence_rule: JSON.stringify({ daySchedules: { '3': { start: '16:00', end: '17:00' } } }),
  hero_photo_storage_path: 'offer-1/hero/a.jpg',
}

type Form = {
  name: string
  page: ReactNode
  amount: 'price' | 'price_per_session'
  read: ReturnType<typeof vi.fn>
  update: ReturnType<typeof vi.fn>
  check: ReturnType<typeof vi.fn>
  answer: (enrolled: boolean) => unknown
}

const enrolledFlag = (enrolled: boolean) => enrolled
const forms: Form[] = [
  {
    name: 'cursul antrenorului',
    page: <CourseFormPage />,
    amount: 'price_per_session',
    read: vi.mocked(coach.getCourseById),
    update: vi.mocked(coach.updateCourse),
    check: vi.mocked(coach.cursulAreInscrieri),
    answer: enrolledFlag,
  },
  {
    name: 'activitatea antrenorului',
    page: <ActivityFormPage />,
    amount: 'price',
    read: vi.mocked(coach.getActivityById),
    update: vi.mocked(coach.updateActivity),
    check: vi.mocked(coach.activitateaAreInscrieri),
    answer: enrolledFlag,
  },
  {
    name: 'cursul clubului',
    page: <ClubCourseFormPage />,
    amount: 'price_per_session',
    read: vi.mocked(club.getClubCourseById),
    update: vi.mocked(club.updateClubCourse),
    check: vi.mocked(coach.cursulAreInscrieri),
    answer: enrolledFlag,
  },
  {
    name: 'activitatea clubului',
    page: <ClubActivityForm />,
    amount: 'price',
    read: vi.mocked(club.getClubActivityById),
    update: vi.mocked(club.updateClubActivity),
    check: vi.mocked(club.getClubActivityEnrollmentCounts),
    answer: (enrolled) =>
      new Map([
        ['offer-1', { active: 0, pending: enrolled ? 1 : 0 }],
        ['offer-2', { active: 3, pending: 0 }],
      ]),
  },
]

const UNVERIFIED = /^Nu am putut verifica înscrierile/
const save = () => screen.getByRole('button', { name: 'Salvează' })
const price = () => screen.getByLabelText(/^Preț/)
const lockedControls = () => [
  price(),
  screen.getByLabelText(/^Sport/),
  screen.getByLabelText(/^Locație/),
  screen.getByRole('radio', { name: 'Lei (RON)' }),
  screen.getByRole('radio', { name: 'Euro (EUR)' }),
]

const newClient = () => new QueryClient({ defaultOptions: { queries: { retry: false } } })

function show(form: Form, queryClient: QueryClient) {
  const router = createMemoryRouter(
    [
      { path: '/offer/:id', element: form.page },
      { path: '*', element: <p>Lista</p> },
    ],
    { initialEntries: ['/offer/offer-1'] },
  )
  return render(
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  )
}

async function open(form: Form, offer: object = saved) {
  form.read.mockResolvedValue(offer)
  show(form, newClient())
  await screen.findByDisplayValue('Oferta salvată')
  return userEvent.setup()
}

async function saveAndRead(form: Form, user: ReturnType<typeof userEvent.setup>) {
  await waitFor(() => expect(save()).toBeEnabled())
  await user.click(save())
  await waitFor(() => expect(form.update).toHaveBeenCalledOnce())
  return form.update.mock.calls[0][1]
}

beforeEach(() => {
  for (const form of forms) {
    form.read.mockReset()
    form.update.mockReset()
    form.check.mockReset()
  }
  vi.mocked(getCursBnr).mockReset()
  vi.mocked(getCursBnr).mockResolvedValue({ date: '2026-09-19', eur_ron_millionths: 5_123_456 })
})

describe.each(forms)('$name', (form) => {
  test('cu înscriși, păstrează cursul salvat și blochează câmpurile', async () => {
    form.check.mockResolvedValue(form.answer(true))
    const user = await open(form)
    expect(await screen.findByText(/^Prețul rămâne cel salvat: .* are înscrieri\.$/)).toBeVisible()
    expect(screen.getByText('Curs salvat pe ofertă: 5 lei/EUR')).toBeVisible()
    for (const control of lockedControls()) expect(control).toBeDisabled()
    expect(
      screen.queryByText('Schimbarea monedei nu convertește automat valorile introduse.'),
    ).not.toBeInTheDocument()
    expect(price()).toHaveAccessibleDescription(/are înscrieri/)
    expect(screen.getByLabelText(/^Sport/)).toHaveAccessibleDescription(/are înscrieri/)
    expect(screen.getByLabelText(/^Locație/)).toHaveAccessibleDescription(/are înscrieri/)
    expect(await saveAndRead(form, user)).toMatchObject({
      currency: 'EUR',
      eur_ron_rate_micros: 5_000_000,
      [form.amount]: 1000,
      sport_id: ids.sport,
      location_id: ids.location,
    })
    expect(getCursBnr).not.toHaveBeenCalled()
  })

  test('fără înscriși, ia cursul BNR și lasă câmpurile deschise', async () => {
    form.check.mockResolvedValue(form.answer(false))
    const user = await open(form)
    expect(await screen.findByText(/Curs BNR din 19.09.2026: 5,123456/)).toBeVisible()
    for (const control of lockedControls()) expect(control).toBeEnabled()
    expect(
      screen.getByText('Schimbarea monedei nu convertește automat valorile introduse.'),
    ).toBeInTheDocument()
    await user.clear(price())
    await user.type(price(), '12')
    await pickSelectMenuValue(screen.getByLabelText(/^Sport/), ids.otherSport)
    expect(await saveAndRead(form, user)).toMatchObject({
      eur_ron_rate_micros: 5_123_456,
      [form.amount]: 1200,
      sport_id: ids.otherSport,
    })
  })

  test('cât verifică, câmpurile stau blocate și salvarea păstrează cursul', async () => {
    form.check.mockReturnValue(new Promise(() => {}))
    const user = await open(form)
    for (const control of lockedControls()) expect(control).toBeDisabled()
    expect(screen.queryByText(UNVERIFIED)).not.toBeInTheDocument()
    expect(await saveAndRead(form, user)).toMatchObject({ eur_ron_rate_micros: 5_000_000 })
    expect(getCursBnr).not.toHaveBeenCalled()
  })

  test('dacă verificarea eșuează, rămân blocate până reușește Reîncearcă', async () => {
    form.check.mockRejectedValueOnce(new Error('down')).mockRejectedValueOnce(new Error('down'))
    form.check.mockResolvedValue(form.answer(false))
    const user = await open(form)
    const retry = await screen.findByRole('button', { name: 'Reîncearcă verificarea înscrierilor' })
    expect(screen.getByText(UNVERIFIED).closest('[role=alert]')).toBeVisible()
    for (const control of lockedControls()) expect(control).toBeDisabled()
    expect(price()).toHaveAccessibleDescription(/nu am putut verifica înscrierile/)
    await user.click(retry)
    await waitFor(() => expect(form.check).toHaveBeenCalledTimes(2))
    await waitFor(() => expect(retry).toHaveTextContent('Reîncearcă'))
    for (const control of lockedControls()) expect(control).toBeDisabled()
    await user.click(retry)
    await waitFor(() => expect(price()).toBeEnabled())
    expect(screen.queryByText(UNVERIFIED)).not.toBeInTheDocument()
  })

  test('cu verificarea eșuată, salvarea păstrează cursul', async () => {
    form.check.mockRejectedValue(new Error('down'))
    const user = await open(form)
    await screen.findByText(UNVERIFIED)
    expect(await saveAndRead(form, user)).toMatchObject({
      eur_ron_rate_micros: 5_000_000,
      [form.amount]: 1000,
    })
  })

  test('cu BNR căzut, se salvează doar oferta cu înscriși', async () => {
    vi.mocked(getCursBnr).mockRejectedValue(new Error('down'))
    form.check.mockResolvedValue(form.answer(true))
    const user = await open(form)
    expect(await saveAndRead(form, user)).toMatchObject({ eur_ron_rate_micros: 5_000_000 })
  })

  test('cu BNR căzut și fără înscriși, salvarea așteaptă cursul', async () => {
    vi.mocked(getCursBnr).mockRejectedValue(new Error('down'))
    form.check.mockResolvedValue(form.answer(false))
    await open(form)
    expect(await screen.findByRole('button', { name: 'Reîncearcă cursul BNR' })).toBeVisible()
    await waitFor(() => expect(save()).toBeDisabled())
  })

  test('la redeschidere, așteaptă oferta proaspătă, nu cursul vechi', async () => {
    form.check.mockResolvedValue(form.answer(true))
    form.read.mockResolvedValueOnce(saved)
    form.read.mockResolvedValue({ ...saved, eur_ron_rate_micros: 5_200_000 })
    const queryClient = newClient()
    const first = show(form, queryClient)
    await screen.findByText('Curs salvat pe ofertă: 5 lei/EUR')
    first.unmount()
    await new Promise((resolve) => setTimeout(resolve))
    show(form, queryClient)
    expect(await screen.findByText(/^Curs salvat pe ofertă/)).toHaveTextContent('5,2 lei/EUR')
  })

  test('oferta în lei cu înscriși rămâne în lei, fără curs', async () => {
    form.check.mockResolvedValue(form.answer(true))
    const user = await open(form, { ...saved, currency: 'RON', eur_ron_rate_micros: null })
    await screen.findByText(/^Prețul rămâne cel salvat/)
    expect(screen.queryByText(/^Curs/)).not.toBeInTheDocument()
    expect(await saveAndRead(form, user)).toMatchObject({
      currency: 'RON',
      eur_ron_rate_micros: null,
      [form.amount]: 1000,
    })
    expect(getCursBnr).not.toHaveBeenCalled()
  })
})

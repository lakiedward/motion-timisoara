import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { vi } from 'vitest'

import ClubCourseFormPage from './ClubCourseFormPage'
import {
  createClubCourse,
  updateClubCourse,
  getClubCourseById,
  getClubRosterForSelect,
  getClubSelectableLocations,
  getMyClub,
} from '@/api/club'
import { fetchSports } from '@/api/sports'
import { saveCoursePackages } from '@/api/course-packages'
import { getCursBnr } from '@/api/bnr-rate'
import { findSelectMenuOption, pickSelectMenuValue } from '@/test/select-menu'
import { setPickerValue } from '@/test/pickers'
import { puneHeroValid } from '@/test/hero-photo'

vi.mock('@/api/course-packages', () => ({
  getCoursePackages: vi.fn().mockResolvedValue([]),
  saveCoursePackages: vi.fn().mockResolvedValue([]),
}))
vi.mock('@/api/offer-hero', () => ({
  schimbaPozaOferta: vi.fn().mockResolvedValue('c/hero/a.jpg'),
  renuntaLaOfertaFaraHero: vi.fn(),
}))

vi.mock('@/api/club', () => ({
  getMyClub: vi.fn(),
  getClubSelectableLocations: vi.fn(),
  getClubRosterForSelect: vi.fn(),
  getClubCourseById: vi.fn(),
  createClubCourse: vi.fn(),
  setClubCourseActive: vi.fn(),
  updateClubCourse: vi.fn(),
}))
vi.mock('@/api/coach', () => ({ cursulAreInscrieri: vi.fn(async () => false) }))
vi.mock('@/api/sports', () => ({ fetchSports: vi.fn() }))
vi.mock('@/api/bnr-rate', async () => {
  const real = await vi.importActual<typeof import('@/api/bnr-rate')>('@/api/bnr-rate')
  return { ...real, getCursBnr: vi.fn() }
})
vi.mock('sonner', () => ({ toast: { error: vi.fn(), success: vi.fn() } }))

const mockedClub = vi.mocked(getMyClub)
const mockedLocations = vi.mocked(getClubSelectableLocations)
const mockedRoster = vi.mocked(getClubRosterForSelect)
const mockedSports = vi.mocked(fetchSports)
const mockedExisting = vi.mocked(getClubCourseById)

const ANTRENOR = 'add649ab-2e81-49d6-952d-31417215b770'
const LOC_COMUNA = 'b6d97609-d740-44aa-b930-fb222ffadb13'
const SPORT = '4c7a30c1-42a4-4bad-839c-f03d2b90e88a'

function renderForm(ruta = '/club/courses/new') {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={[ruta]}>
        <Routes>
          <Route path="/club/courses/new" element={<ClubCourseFormPage />} />
          <Route path="/club/courses/:id/edit" element={<ClubCourseFormPage />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  )
}

async function punePozaHero() {
  await puneHeroValid()
}

async function completeazaProgram(user: ReturnType<typeof userEvent.setup>, zi = 'Luni') {
  await user.click(screen.getByRole('button', { name: zi }))
  const grup = screen.getByRole('group', { name: zi })
  setPickerValue(within(grup).getByLabelText('Ora start'), '18:00')
  setPickerValue(within(grup).getByLabelText('Ora final'), '19:00')
}

beforeEach(() => {
  vi.clearAllMocks()
  mockedClub.mockResolvedValue({ id: 'club-1', name: 'UI Audit Club TM' } as never)
  mockedSports.mockResolvedValue([{ id: SPORT, name: 'Înot' }] as never)
  mockedRoster.mockResolvedValue([{ user_id: ANTRENOR, name: 'Audit Antrenor' }] as never)
  mockedLocations.mockResolvedValue([
    { id: LOC_COMUNA, name: 'Bazin Olimpic Timișoara', city: 'Timișoara' },
  ] as never)
  vi.mocked(getCursBnr).mockResolvedValue({ date: '2026-09-19', eur_ron_millionths: 5123456 })
})

// --- Criteriul 1: precompletarea nu mai pierde antrenorul si locatia ---
test('la editare, antrenorul salvat apare selectat chiar dacă lista lui vine după curs', async () => {
  // Cursul se rezolvă imediat, listele mai târziu — exact ordinea care spărgea
  // select-urile: `reset` punea o valoare fără `<option>`, iar efectul nu se relua.
  mockedExisting.mockResolvedValue({
    id: 'c1',
    club_id: 'club-1',
    name: 'Înot avansat',
    sport_id: SPORT,
    location_id: LOC_COMUNA,
    coach_id: ANTRENOR,
    level: 'avansat',
    age_from: 9,
    age_to: 14,
    capacity: 14,
    price_per_session: 7500,
    description: '',
  } as never)
  mockedRoster.mockImplementation(
    () =>
      new Promise((r) =>
        setTimeout(() => r([{ user_id: ANTRENOR, name: 'Audit Antrenor' }] as never), 40),
      ),
  )

  renderForm('/club/courses/c1/edit')
  await screen.findByDisplayValue('Înot avansat')

  await waitFor(() => {
    expect(screen.getByLabelText(/^Antrenor/)).toHaveAttribute('data-value', ANTRENOR)
    expect(screen.getByLabelText(/^Locație/)).toHaveAttribute('data-value', LOC_COMUNA)
  })
})

// --- Criteriul 4: selectul include si salile comune ale platformei ---
test('selectul de locație folosește lista utilizabilă, nu doar locațiile proprii', async () => {
  renderForm()
  // Selectul se randează imediat; abia opțiunea dovedește că lista a sosit.
  await findSelectMenuOption(await screen.findByLabelText(/^Locație/), 'Bazin Olimpic Timișoara')
  // La creare nu exista curs, deci nicio locatie de pastrat.
  expect(mockedLocations).toHaveBeenCalledWith('club-1', null)
})

// Regresie (Bugbot): filtrul `is_active` nu are voie sa scoata din lista locatia
// deja pusa pe curs. Altfel editarea unui curs a carui sala a fost dezactivata
// pierde locatia — exact esecul pe care acest set de schimbari il repara.
test('locația dezactivată a unui curs rămâne în listă la editare', async () => {
  mockedExisting.mockResolvedValue({
    id: 'c1',
    club_id: 'club-1',
    name: 'Înot avansat',
    sport_id: SPORT,
    location_id: 'loc-inactiva',
    coach_id: ANTRENOR,
    level: 'avansat',
    age_from: 9,
    age_to: 14,
    capacity: 14,
    price_per_session: 7500,
    description: '',
  } as never)
  mockedLocations.mockResolvedValue([
    { id: LOC_COMUNA, name: 'Bazin Olimpic Timișoara', city: 'Timișoara' },
    { id: 'loc-inactiva', name: 'Sala Închisă', city: 'Timișoara' },
  ] as never)

  renderForm('/club/courses/c1/edit')
  await screen.findByDisplayValue('Înot avansat')

  // Interogarea primeste locatia curenta, ca sa o poata pastra chiar inactiva.
  await waitFor(() => expect(mockedLocations).toHaveBeenCalledWith('club-1', 'loc-inactiva'))
  await waitFor(() =>
    expect(screen.getByLabelText(/^Locație/)).toHaveAttribute('data-value', 'loc-inactiva'),
  )
})

// --- Criteriul 3: fiecare camp gresit e marcat si legat de mesajul lui ---
test('validarea marchează toate câmpurile greșite și leagă fiecare mesaj de câmpul lui', async () => {
  const user = userEvent.setup()
  renderForm()
  await screen.findByLabelText(/^Nume curs/)
  await user.click(screen.getByRole('button', { name: 'Salvează' }))

  for (const eticheta of [
    'Nume curs',
    'Antrenor',
    'Sport',
    'Locație',
    'Descriere',
    'Preț / ședință (lei)',
  ]) {
    const camp = screen.getByLabelText(new RegExp(`^${eticheta.replace(/[()/]/g, '\\$&')}`))
    await waitFor(() => expect(camp).toHaveAttribute('aria-invalid', 'true'))
    const id = camp.getAttribute('aria-describedby')
    expect(id, `${eticheta} nu are aria-describedby`).toBeTruthy()
    expect(document.getElementById(id as string)?.textContent).toBeTruthy()
  }
  // Câmpurile opționale nu se marchează degeaba.
  expect(screen.getByLabelText('Capacitate')).not.toHaveAttribute('aria-invalid', 'true')
  expect(screen.getByText('Selectează cel puțin o zi și completează orele.')).toBeInTheDocument()
})

// --- Criteriul 2: tinta de tap sub 1024 px ---
test('câmpurile și acțiunea de trimitere au ținta de 44 px', async () => {
  renderForm()
  const nume = await screen.findByLabelText(/Nume curs/)
  expect(nume.className).toMatch(/(^| )h-touch-target( |$)/)
  const select = screen.getByLabelText(/Antrenor/)
  expect(select.className).toMatch(/(^| )h-touch-target( |$)/)
  const salveaza = screen.getByRole('button', { name: 'Salvează' })
  expect(salveaza.className).toMatch(/(^| )h-touch-target( |$)/)
  expect(salveaza.className).not.toMatch(/lg:h-9/)
})

// --- Criteriul 7: fara select gol neexplicat ---
test('mesajul „Adaugă o locație” apare doar când nu există nicio locație utilizabilă', async () => {
  mockedLocations.mockResolvedValue([])
  const { unmount } = renderForm()
  expect(await screen.findByText(/Nu ai locații/)).toBeInTheDocument()
  unmount()

  mockedLocations.mockResolvedValue([
    { id: LOC_COMUNA, name: 'Bazin Olimpic Timișoara', city: 'Timișoara' },
  ] as never)
  renderForm()
  await findSelectMenuOption(await screen.findByLabelText(/^Locație/), 'Bazin Olimpic Timișoara')
  expect(screen.queryByText(/Nu ai locații/)).not.toBeInTheDocument()
})

// --- Criteriul 5: salvarea reusita duce in lista, cu mesaj ---
test('salvarea reușită creează cursul și duce înapoi în listă', async () => {
  const user = userEvent.setup()
  vi.mocked(createClubCourse).mockResolvedValue({ id: 'c-nou' } as never)
  renderForm()
  await user.type(await screen.findByLabelText(/^Nume curs/), 'Curs nou de test')
  await pickSelectMenuValue(screen.getByLabelText(/^Antrenor/), ANTRENOR)
  await pickSelectMenuValue(screen.getByLabelText(/^Sport/), SPORT)
  await pickSelectMenuValue(screen.getByLabelText(/^Locație/), LOC_COMUNA)
  await user.type(screen.getByLabelText(/^Preț \/ ședință \(lei\)/), '80')
  await completeazaProgram(user)
  await punePozaHero()
  await user.type(screen.getByLabelText(/^Descriere/), 'Înot pentru începători.')
  await user.click(screen.getByRole('button', { name: 'Salvează' }))

  await waitFor(() => expect(createClubCourse).toHaveBeenCalled())
  expect(vi.mocked(createClubCourse).mock.calls[0][1]).toMatchObject({
    recurrence_rule: JSON.stringify({
      daySchedules: { '1': { start: '18:00', end: '19:00' } },
    }),
  })
  const { toast } = await import('sonner')
  expect(toast.success).toHaveBeenCalledWith('Curs creat. Ședințele au fost generate din program.')
})

// --- Criteriul 6: salvarea esuata pastreaza ce ai scris ---
test('salvarea eșuată păstrează valorile completate și anunță eroarea', async () => {
  const user = userEvent.setup()
  vi.mocked(createClubCourse).mockRejectedValue(new Error('500'))
  renderForm()
  await user.type(await screen.findByLabelText(/^Nume curs/), 'Curs care nu se salvează')
  await pickSelectMenuValue(screen.getByLabelText(/^Antrenor/), ANTRENOR)
  await pickSelectMenuValue(screen.getByLabelText(/^Sport/), SPORT)
  await pickSelectMenuValue(screen.getByLabelText(/^Locație/), LOC_COMUNA)
  await user.type(screen.getByLabelText(/^Preț \/ ședință \(lei\)/), '80')
  await completeazaProgram(user)
  await punePozaHero()
  await user.type(screen.getByLabelText(/^Descriere/), 'Înot pentru începători.')
  await user.click(screen.getByRole('button', { name: 'Salvează' }))

  const { toast } = await import('sonner')
  await waitFor(() => expect(toast.error).toHaveBeenCalledWith('Nu am putut salva cursul.'))
  // Într-un formular cu 10 câmpuri, pierderea datelor la eroare e cel mai scump lucru.
  expect(screen.getByLabelText(/^Nume curs/)).toHaveValue('Curs care nu se salvează')
  expect(screen.getByLabelText(/^Preț \/ ședință \(lei\)/)).toHaveValue(80)
})

// --- Criteriul 8: structura si titlurile celor doua moduri ---
test('titlul urmează modul: „Curs nou” la creare, „Editează cursul” la editare', async () => {
  const { unmount } = renderForm()
  expect(await screen.findByRole('heading', { name: 'Curs nou' })).toBeInTheDocument()
  unmount()

  mockedExisting.mockResolvedValue({
    id: 'c1',
    club_id: 'club-1',
    name: 'Înot avansat',
    sport_id: SPORT,
    location_id: LOC_COMUNA,
    coach_id: ANTRENOR,
    level: 'avansat',
    age_from: 9,
    age_to: 14,
    capacity: 14,
    price_per_session: 7500,
    description: '',
  } as never)
  renderForm('/club/courses/c1/edit')
  expect(await screen.findByRole('heading', { name: 'Editează cursul' })).toBeInTheDocument()
})

test('EUR citește cursul BNR și îl îngheață pe cursul de club', async () => {
  const user = userEvent.setup()
  vi.mocked(createClubCourse).mockResolvedValue({ id: 'c-eur' } as never)
  renderForm()
  await user.type(await screen.findByLabelText(/^Nume curs/), 'Curs euro')
  await pickSelectMenuValue(screen.getByLabelText(/^Antrenor/), ANTRENOR)
  await pickSelectMenuValue(screen.getByLabelText(/^Sport/), SPORT)
  await pickSelectMenuValue(screen.getByLabelText(/^Locație/), LOC_COMUNA)
  await user.click(screen.getByRole('radio', { name: 'Euro (EUR)' }))
  expect(await screen.findByText('Curs BNR din 19.09.2026: 5,123456 lei/EUR')).toBeInTheDocument()
  expect(screen.queryByLabelText('Cursul tău: 1 EUR în lei')).not.toBeInTheDocument()
  await user.type(screen.getByLabelText(/^Preț \/ ședință \(EUR\)/), '25')
  await completeazaProgram(user)
  await punePozaHero()
  await user.type(screen.getByLabelText(/^Descriere/), 'Înot pentru începători.')
  await user.click(screen.getByRole('button', { name: 'Salvează' }))
  await waitFor(() => expect(createClubCourse).toHaveBeenCalled())
  expect(vi.mocked(createClubCourse).mock.calls[0][1]).toMatchObject({
    currency: 'EUR',
    eur_ron_rate_micros: 5123456,
    price_per_session: 2500,
  })
})

test('cât timp listele se încarcă, selecturile spun asta și salvarea nu pornește', async () => {
  let gataLocatii: (value: never) => void = () => {}
  mockedLocations.mockReturnValue(new Promise((resolve) => (gataLocatii = resolve)))
  renderForm()
  await findSelectMenuOption(await screen.findByLabelText(/^Antrenor/), 'Audit Antrenor')
  expect(screen.getByLabelText(/^Locație/)).toHaveTextContent('Se încarcă…')
  expect(screen.getByRole('button', { name: 'Salvează' })).toBeDisabled()
  expect(screen.getByRole('status')).toHaveTextContent('Se încarcă opțiunile…')
  gataLocatii([{ id: LOC_COMUNA, name: 'Bazin Olimpic Timișoara', city: 'Timișoara' }] as never)
  await waitFor(() => expect(screen.getByRole('button', { name: 'Salvează' })).toBeEnabled())
  expect(screen.queryByText('Se încarcă opțiunile…')).not.toBeInTheDocument()
})

test('pe un link de curs inexistent apare „Cursul nu a fost găsit.”, nu un formular gol', async () => {
  mockedExisting.mockResolvedValue(null)
  renderForm('/club/courses/lipsa/edit')
  expect(await screen.findByText('Cursul nu a fost găsit.')).toBeInTheDocument()
  expect(screen.getByRole('link', { name: /Înapoi/ })).toHaveAttribute('href', '/club/courses')
  expect(screen.queryByRole('heading', { name: 'Editează cursul' })).not.toBeInTheDocument()
})

test('cursul altui club nu se deschide în formularul clubului', async () => {
  mockedExisting.mockResolvedValue({ id: 'c9', club_id: 'alt-club', name: 'Străin' } as never)
  renderForm('/club/courses/c9/edit')
  expect(await screen.findByText('Cursul nu a fost găsit.')).toBeInTheDocument()
  expect(screen.queryByDisplayValue('Străin')).not.toBeInTheDocument()
})

test('dacă cursul nu se poate citi, Reîncearcă repetă citirea', async () => {
  mockedExisting.mockRejectedValueOnce(new Error('retea'))
  renderForm('/club/courses/c1/edit')
  expect(await screen.findByText('Nu am putut încărca cursul.')).toBeInTheDocument()
  mockedExisting.mockResolvedValue({ id: 'c1', club_id: 'club-1', name: 'Înot avansat' } as never)
  await userEvent.setup().click(screen.getByRole('button', { name: 'Reîncearcă' }))
  expect(await screen.findByRole('heading', { name: 'Editează cursul' })).toBeInTheDocument()
})

test('secțiunile cursului au aceeași ordine ca la antrenor', async () => {
  renderForm()
  await screen.findByLabelText(/^Nume curs/)
  const titluri = [
    'Cine îl organizează',
    'Despre curs',
    'Program',
    'Copii și locuri',
    'Preț',
    'Poza din capul paginii',
  ]
  const noduri = titluri.map((t) => screen.getByText(t, { selector: '[data-slot="card-title"]' }))
  for (let i = 1; i < noduri.length; i += 1) {
    expect(
      noduri[i - 1].compareDocumentPosition(noduri[i]) & Node.DOCUMENT_POSITION_FOLLOWING,
      `${titluri[i - 1]} înainte de ${titluri[i]}`,
    ).toBeTruthy()
  }
  expect(screen.getByLabelText(/^Descriere/)).toBeRequired()
  expect(screen.getByLabelText('Capacitate')).not.toBeRequired()
})

test('clubul definește pachete la cursul nou', async () => {
  const user = userEvent.setup()
  vi.mocked(createClubCourse).mockResolvedValue({ id: 'c-nou' } as never)
  renderForm()
  await user.type(await screen.findByLabelText(/^Nume curs/), 'Curs nou de test')
  await pickSelectMenuValue(screen.getByLabelText(/^Antrenor/), ANTRENOR)
  await pickSelectMenuValue(screen.getByLabelText(/^Sport/), SPORT)
  await pickSelectMenuValue(screen.getByLabelText(/^Locație/), LOC_COMUNA)
  await user.type(screen.getByLabelText(/^Preț \/ ședință \(lei\)/), '80')
  await completeazaProgram(user)
  await punePozaHero()
  await user.type(screen.getByLabelText(/^Descriere/), 'Înot pentru începători.')
  await user.click(screen.getByRole('button', { name: 'Adaugă un pachet' }))
  await user.type(screen.getByLabelText('Număr de ședințe'), '4')
  await user.type(screen.getByLabelText('Preț total (lei)'), '300')
  expect(screen.getByText('Înseamnă 75,00 lei / ședință.')).toBeInTheDocument()
  await user.click(screen.getByRole('button', { name: 'Salvează' }))
  await waitFor(() => expect(saveCoursePackages).toHaveBeenCalled())
  expect(vi.mocked(saveCoursePackages).mock.calls[0]).toEqual([
    'c-nou',
    [{ sessions: '4', price: '300', validity: 'NONE' }],
  ])
})

const CAPACITATE_REFUZATA = {
  code: '23514',
  hint: 'capacity_below_enrolled',
  details: '{"enrolled": 12}',
  message:
    'Sunt deja 12 înscriși, cu tot cu plățile în așteptare. Numărul total de locuri nu poate fi mai mic de 12.',
}

test('sub numărul de înscriși, mesajul serverului apare la locuri și datele rămân', async () => {
  const user = userEvent.setup()
  vi.mocked(createClubCourse).mockRejectedValue(CAPACITATE_REFUZATA)
  renderForm()
  await user.type(await screen.findByLabelText(/^Nume curs/), 'Curs de seară')
  await pickSelectMenuValue(screen.getByLabelText(/^Antrenor/), ANTRENOR)
  await pickSelectMenuValue(screen.getByLabelText(/^Sport/), SPORT)
  await pickSelectMenuValue(screen.getByLabelText(/^Locație/), LOC_COMUNA)
  await user.type(screen.getByLabelText(/^Preț \/ ședință \(lei\)/), '80')
  await user.type(screen.getByLabelText(/^Capacitate/), '5')
  await completeazaProgram(user)
  await punePozaHero()
  await user.type(screen.getByLabelText(/^Descriere/), 'Înot pentru începători.')
  await user.click(screen.getByRole('button', { name: 'Salvează' }))
  const locuri = screen.getByLabelText(/^Capacitate/)
  await waitFor(() => expect(locuri).toHaveAccessibleDescription(/Sunt deja 12 înscriși/))
  expect(locuri).toHaveAttribute('aria-invalid', 'true')
  expect(locuri).toHaveFocus()
  expect(locuri).toHaveValue(5)
  const { toast } = await import('sonner')
  expect(toast.error).not.toHaveBeenCalled()
  expect(screen.getByLabelText(/^Nume curs/)).toHaveValue('Curs de seară')
})

test.each(['new', 'c1/edit'])('respinge capacitatea negativă la %s', async (route) => {
  const user = userEvent.setup()
  if (route === 'c1/edit') {
    mockedExisting.mockResolvedValue({
      id: 'c1',
      club_id: 'club-1',
      name: 'Înot',
      coach_id: ANTRENOR,
      sport_id: SPORT,
      location_id: LOC_COMUNA,
      capacity: 14,
    } as never)
  }
  renderForm('/club/courses/' + route)
  const field = await screen.findByLabelText(/^Capacitate/)
  if (route === 'c1/edit') await waitFor(() => expect(field).toHaveValue(14))
  await user.clear(field)
  await user.type(field, '-3')
  await user.click(screen.getByRole('button', { name: 'Salvează' }))
  expect(await screen.findByText('Capacitatea nu poate fi negativă.')).toBeVisible()
  expect(field).toHaveAccessibleDescription(/Capacitatea nu poate fi negativă/)
  expect(createClubCourse).not.toHaveBeenCalled()
  expect(updateClubCourse).not.toHaveBeenCalled()
  await user.clear(field)
  await waitFor(() => expect(field).toHaveAttribute('aria-invalid', 'false'))
  await user.type(field, '0')
  await user.click(screen.getByRole('button', { name: 'Salvează' }))
  expect(field).toHaveAttribute('aria-invalid', 'false')
})

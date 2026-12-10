import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { toast } from 'sonner'

import PhotoUploadPage from './PhotoUploadPage'
import { RequireAuth } from '@/routes/guards'
import { signOut } from '@/api/auth'
import { schimbaPozaHero } from '@/api/camp-photos'
import { setClubImage } from '@/api/club-images'
import { setMyCoachPhoto } from '@/api/coach-profile/coach-photo'
import { schimbaPozaOferta } from '@/api/offer-hero'
import { adaugaPozeGalerie, getPozeGalerie } from '@/api/photo-gallery'
import {
  getPhotoUploadLink,
  markPhotoUploadLinkUsed,
  type PhotoUploadLink,
} from '@/api/photo-upload-links'

const LINK_ID = '11111111-2222-4333-8444-555555555555'
const COURSE_ID = '6067a42b-a042-4aba-8701-17b5b34fc86f'
const FUTURE = '2099-01-01T10:00:00.000Z'

type TestUser = { id: string; email: string; role: 'COACH' | 'CLUB'; name: string }
const auth = vi.hoisted(() => ({ user: null as TestUser | null }))

vi.mock('@/lib/auth-context', () => ({
  useAuth: () => ({ user: auth.user, loading: false, profileError: null, refresh: vi.fn() }),
}))
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }))
vi.mock('@/api/auth', async (original) => ({
  ...(await original<typeof import('@/api/auth')>()),
  signOut: vi.fn(),
}))
vi.mock('@/api/photo-upload-links', async (original) => ({
  ...(await original<typeof import('@/api/photo-upload-links')>()),
  getPhotoUploadLink: vi.fn(),
  markPhotoUploadLinkUsed: vi.fn(),
}))
vi.mock('@/api/photo-gallery', async (original) => ({
  ...(await original<typeof import('@/api/photo-gallery')>()),
  getPozeGalerie: vi.fn(),
  adaugaPozeGalerie: vi.fn(),
}))
vi.mock('@/api/offer-hero', () => ({ schimbaPozaOferta: vi.fn() }))
vi.mock('@/api/camp-photos', async (original) => ({
  ...(await original<typeof import('@/api/camp-photos')>()),
  schimbaPozaHero: vi.fn(),
}))
vi.mock('@/api/club-images', () => ({ setClubImage: vi.fn(), clearClubImage: vi.fn() }))
vi.mock('@/api/coach-profile/coach-photo', () => ({
  setMyCoachPhoto: vi.fn(),
  clearMyCoachPhoto: vi.fn(),
  getMyCoachPhotoPath: vi.fn(),
}))

const getLink = vi.mocked(getPhotoUploadLink)
const markUsed = vi.mocked(markPhotoUploadLinkUsed)

const COACH: TestUser = { id: 'coach-1', email: 'antrenor@example.com', role: 'COACH', name: 'Ana' }

function link(overrides: Partial<PhotoUploadLink> = {}): PhotoUploadLink {
  return {
    status: 'ready',
    id: LINK_ID,
    place: 'course_gallery',
    targetId: COURSE_ID,
    targetName: 'Înot pentru începători',
    expiresAt: FUTURE,
    usedAt: null,
    ...overrides,
  }
}

function Probe() {
  const location = useLocation()
  return <p>la {location.pathname + location.search}</p>
}

function renderPage() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[`/incarca-poze/${LINK_ID}`]}>
        <Routes>
          <Route element={<RequireAuth />}>
            <Route path="/incarca-poze/:linkId" element={<PhotoUploadPage />} />
          </Route>
          <Route path="*" element={<Probe />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  )
}

function photo(name = 'poza.jpg', type = 'image/jpeg') {
  return new File(['x'], name, { type })
}

beforeEach(() => {
  auth.user = COACH
  markUsed.mockResolvedValue(true)
  vi.mocked(getPozeGalerie).mockResolvedValue([])
  vi.stubGlobal(
    'URL',
    Object.assign(URL, { createObjectURL: () => 'blob:x', revokeObjectURL: vi.fn() }),
  )
})

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
  vi.clearAllMocks()
})

test('a signed-out visitor goes to login and comes back to the same link', () => {
  auth.user = null
  renderPage()
  expect(
    screen.getByText(`la /login?returnUrl=${encodeURIComponent(`/incarca-poze/${LINK_ID}`)}`),
  ).toBeInTheDocument()
  expect(getLink).not.toHaveBeenCalled()
})

test('gallery link: shows the target, adds photos and marks the link used once', async () => {
  getLink.mockResolvedValue(link())
  vi.mocked(adaugaPozeGalerie).mockResolvedValue({ adaugate: 2, refuzate: [] })
  const user = userEvent.setup()
  renderPage()

  expect(await screen.findByRole('heading', { name: 'Înot pentru începători' })).toBeInTheDocument()
  expect(screen.getByText('Galeria cursului')).toBeInTheDocument()
  expect(screen.getByText(/Linkul merge până la/)).toBeInTheDocument()
  expect(screen.getByRole('link', { name: 'Deschide pagina de editare' })).toHaveAttribute(
    'href',
    `/coach/courses/${COURSE_ID}/edit`,
  )

  const input = document.querySelector('input[type="file"]') as HTMLInputElement
  await user.click(screen.getByRole('checkbox'))
  await user.upload(input, [photo('a.jpg'), photo('b.jpg')])

  expect(
    (await screen.findByText('Gata. Întoarce-te în conversația cu asistentul.')).closest('p'),
  ).toHaveAttribute('role', 'status')
  expect(vi.mocked(adaugaPozeGalerie).mock.calls[0][0]).toMatchObject({
    tabel: 'course_photos',
    id: COURSE_ID,
  })
  expect(markUsed).toHaveBeenCalledTimes(1)
  expect(markUsed).toHaveBeenCalledWith(LINK_ID)

  await user.upload(input, [photo('c.jpg')])
  await waitFor(() => expect(adaugaPozeGalerie).toHaveBeenCalledTimes(2))
  expect(markUsed).toHaveBeenCalledTimes(1)
})

test('gallery link: a rejected upload does not mark the link used', async () => {
  getLink.mockResolvedValue(link({ place: 'camp_gallery' }))
  vi.mocked(adaugaPozeGalerie).mockResolvedValue({
    adaugate: 0,
    refuzate: ['mare.jpg: Poza e prea mare și nu am putut-o micșora. Alege altă poză.'],
  })
  const user = userEvent.setup()
  renderPage()

  await screen.findByText('Galeria taberei')
  await user.click(screen.getByRole('checkbox'))
  await user.upload(
    document.querySelector('input[type="file"]') as HTMLInputElement,
    photo('mare.jpg'),
  )

  await waitFor(() =>
    expect(toast.error).toHaveBeenCalledWith(
      'mare.jpg: Poza e prea mare și nu am putut-o micșora. Alege altă poză.',
    ),
  )
  expect(markUsed).not.toHaveBeenCalled()
  expect(screen.queryByText(/Gata\./)).not.toBeInTheDocument()
})

test('course hero link: uploads through the site function and marks the link used', async () => {
  getLink.mockResolvedValue(link({ place: 'course_hero' }))
  vi.mocked(schimbaPozaOferta).mockResolvedValue('path')
  const user = userEvent.setup()
  renderPage()

  const file = photo()
  await user.upload(await screen.findByLabelText('Poza principală a cursului'), file)

  expect(
    await screen.findByText('Gata. Întoarce-te în conversația cu asistentul.'),
  ).toBeInTheDocument()
  expect(schimbaPozaOferta).toHaveBeenCalledWith('courses', 'course-photos', COURSE_ID, file)
  expect(markUsed).toHaveBeenCalledWith(LINK_ID)
})

test('a file that is too large shows why and keeps the link unused', async () => {
  getLink.mockResolvedValue(link({ place: 'activity_hero' }))
  vi.mocked(schimbaPozaOferta).mockRejectedValue({
    statusCode: '413',
    message: 'The object exceeded the maximum allowed size',
  })
  const user = userEvent.setup()
  renderPage()

  await user.upload(await screen.findByLabelText('Poza principală a activității'), photo())

  expect(await screen.findByRole('alert')).toHaveTextContent(
    'Poza e prea mare și nu am putut-o micșora. Alege altă poză.',
  )
  expect(markUsed).not.toHaveBeenCalled()
})

test('a file that is not an image is refused before upload', async () => {
  getLink.mockResolvedValue(link({ place: 'camp_hero' }))
  const user = userEvent.setup({ applyAccept: false })
  renderPage()

  await user.upload(
    await screen.findByLabelText('Poza principală a taberei'),
    photo('notite.pdf', 'application/pdf'),
  )

  expect(toast.error).toHaveBeenCalledWith('Poza trebuie să fie o imagine.')
  expect(schimbaPozaHero).not.toHaveBeenCalled()
  expect(markUsed).not.toHaveBeenCalled()
})

test('club logo link uploads to the club and links to the club profile', async () => {
  auth.user = { ...COACH, id: 'club-user', role: 'CLUB' }
  getLink.mockResolvedValue(
    link({ place: 'club_logo', targetId: 'club-1', targetName: 'CS Delfinul' }),
  )
  vi.mocked(setClubImage).mockResolvedValue('path')
  const user = userEvent.setup()
  renderPage()

  const file = photo()
  await user.upload(await screen.findByLabelText('Logoul clubului'), file)

  await screen.findByText('Gata. Întoarce-te în conversația cu asistentul.')
  expect(setClubImage).toHaveBeenCalledWith('club-1', 'logo', file)
  expect(screen.getByRole('link', { name: 'Deschide pagina de editare' })).toHaveAttribute(
    'href',
    '/club/profile',
  )
})

test('profile photo link names the place and uses the coach photo function', async () => {
  getLink.mockResolvedValue(link({ place: 'profile_photo', targetId: 'coach-1', targetName: null }))
  vi.mocked(setMyCoachPhoto).mockResolvedValue('path')
  const user = userEvent.setup()
  renderPage()

  expect(await screen.findByRole('heading', { name: 'Poza ta de profil' })).toBeInTheDocument()
  const file = photo()
  await user.upload(screen.getByLabelText('Poza ta de profil', { selector: 'input' }), file)
  await screen.findByText('Gata. Întoarce-te în conversația cu asistentul.')
  expect(setMyCoachPhoto).toHaveBeenCalledWith(file)
})

test.each([
  ['expired', 'Linkul a expirat', 'Deschide pagina de editare', `/coach/courses/${COURSE_ID}/edit`],
  [
    'used',
    'Linkul a fost deja folosit',
    'Deschide pagina de editare',
    `/coach/courses/${COURSE_ID}/edit`,
  ],
  ['target_missing', 'Nu mai găsim ce voiai să schimbi', 'Mergi la contul tău', '/coach/courses'],
] as const)(
  '%s link explains why and offers the right way out',
  async (status, title, action, href) => {
    getLink.mockResolvedValue(link({ status, targetName: null }))
    renderPage()

    expect(await screen.findByRole('alert')).toHaveTextContent(title)
    expect(screen.getByRole('link', { name: action })).toHaveAttribute('href', href)
    expect(screen.queryByRole('checkbox')).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Schimbă contul' })).not.toBeInTheDocument()
  },
)

test('a link of another account offers to switch account and come back', async () => {
  getLink.mockResolvedValue(
    link({ status: 'not_found', place: null, targetId: null, targetName: null, expiresAt: null }),
  )
  vi.mocked(signOut).mockResolvedValue({ error: null } as Awaited<ReturnType<typeof signOut>>)
  const user = userEvent.setup()
  renderPage()

  expect(await screen.findByRole('alert')).toHaveTextContent(
    'Linkul nu există sau e pentru alt cont',
  )
  expect(screen.getByText('antrenor@example.com')).toBeInTheDocument()
  expect(screen.getByRole('link', { name: 'Mergi la contul tău' })).toHaveAttribute(
    'href',
    '/coach',
  )

  await user.click(screen.getByRole('button', { name: 'Schimbă contul' }))

  expect(signOut).toHaveBeenCalled()
  expect(
    await screen.findByText(
      `la /login?returnUrl=${encodeURIComponent(`/incarca-poze/${LINK_ID}`)}`,
    ),
  ).toBeInTheDocument()
})

test('a network error can be retried', async () => {
  getLink.mockRejectedValueOnce(new Error('offline')).mockResolvedValueOnce(link())
  const user = userEvent.setup()
  renderPage()

  expect(await screen.findByRole('alert')).toHaveTextContent('Nu am putut deschide linkul')
  await user.click(screen.getByRole('button', { name: 'Încearcă din nou' }))
  expect(await screen.findByRole('heading', { name: 'Înot pentru începători' })).toBeInTheDocument()
})

test('a full gallery keeps the add button first and shows four photos until asked', async () => {
  getLink.mockResolvedValue(link())
  vi.mocked(getPozeGalerie).mockResolvedValue(
    Array.from({ length: 6 }, (_, i) => ({
      id: `p${i}`,
      storage_path: `${COURSE_ID}/gallery/p${i}.jpg`,
      display_order: i,
      caption: null,
      url: `https://example.test/p${i}.jpg`,
    })),
  )
  const user = userEvent.setup()
  renderPage()

  const add = await screen.findByRole('button', { name: 'Adaugă poze' })
  const list = await screen.findByRole('list', { name: 'Pozele din galerie' })
  expect(add.compareDocumentPosition(list) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  expect(screen.getAllByRole('img')).toHaveLength(4)

  await user.click(screen.getByRole('button', { name: 'Vezi toate cele 6 poze' }))

  expect(screen.getAllByRole('img')).toHaveLength(6)
  expect(screen.queryByRole('button', { name: /Vezi toate/ })).not.toBeInTheDocument()
  await waitFor(() => expect(screen.getByLabelText('Descrierea pozei 5')).toHaveFocus())
})

const SOON = new Date(Date.now() + 60_000).toISOString()

function afterExpiry() {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date(new Date(SOON).getTime() + 1000))
}

test('a link that expires while open refuses the next upload and says why', async () => {
  getLink.mockResolvedValue(link({ place: 'course_hero', expiresAt: SOON }))
  const user = userEvent.setup()
  renderPage()

  const input = await screen.findByLabelText('Poza principală a cursului')
  afterExpiry()
  await user.upload(input, photo())

  expect(await screen.findByRole('alert')).toHaveTextContent('Linkul a expirat')
  expect(schimbaPozaOferta).not.toHaveBeenCalled()
  expect(markUsed).not.toHaveBeenCalled()
})

test('an expired gallery link blocks the add button before the file picker opens', async () => {
  getLink.mockResolvedValue(link({ expiresAt: SOON }))
  const user = userEvent.setup()
  renderPage()

  await user.click(await screen.findByRole('checkbox'))
  afterExpiry()
  await user.click(screen.getByRole('button', { name: 'Adaugă poze' }))

  expect(await screen.findByRole('alert')).toHaveTextContent('Linkul a expirat')
  expect(adaugaPozeGalerie).not.toHaveBeenCalled()
})

test('after an upload, expiry keeps the success and removes the picker', async () => {
  getLink.mockResolvedValue(link({ place: 'course_hero', expiresAt: SOON }))
  vi.mocked(schimbaPozaOferta).mockResolvedValue('path')
  const user = userEvent.setup()
  renderPage()

  await user.upload(await screen.findByLabelText('Poza principală a cursului'), photo())
  await screen.findByText('Gata. Întoarce-te în conversația cu asistentul.')
  afterExpiry()
  window.dispatchEvent(new Event('focus'))

  expect(
    await screen.findByText('Linkul a expirat. Pentru alte poze, cere asistentului un link nou.'),
  ).toBeInTheDocument()
  expect(screen.getByText('Gata. Întoarce-te în conversația cu asistentul.')).toBeInTheDocument()
  expect(screen.queryByLabelText('Poza principală a cursului')).not.toBeInTheDocument()
})

test('success shows only after the link is closed, and closing can be retried alone', async () => {
  getLink.mockResolvedValue(link({ place: 'course_hero' }))
  vi.mocked(schimbaPozaOferta).mockResolvedValue('path')
  markUsed.mockRejectedValueOnce(new Error('offline')).mockResolvedValueOnce(true)
  const user = userEvent.setup()
  renderPage()

  await user.upload(await screen.findByLabelText('Poza principală a cursului'), photo())

  expect(await screen.findByRole('alert')).toHaveTextContent(
    'Poza e salvată, dar nu am putut închide linkul.',
  )
  expect(screen.queryByText(/Gata\./)).not.toBeInTheDocument()

  await user.click(screen.getByRole('button', { name: 'Reîncearcă' }))

  expect(
    await screen.findByText('Gata. Întoarce-te în conversația cu asistentul.'),
  ).toBeInTheDocument()
  expect(markUsed).toHaveBeenCalledTimes(2)
  expect(schimbaPozaOferta).toHaveBeenCalledTimes(1)
})

test('a failed sign-out is shown and the switch can be tried again', async () => {
  getLink.mockResolvedValue(
    link({ status: 'not_found', place: null, targetId: null, targetName: null, expiresAt: null }),
  )
  vi.mocked(signOut).mockResolvedValue({ error: new Error('offline') } as Awaited<
    ReturnType<typeof signOut>
  >)
  const user = userEvent.setup()
  renderPage()

  await user.click(await screen.findByRole('button', { name: 'Schimbă contul' }))

  expect(
    (await screen.findByText('Nu te-am putut deconecta. Încearcă din nou.')).closest('p'),
  ).toHaveAttribute('role', 'alert')
  expect(screen.getByRole('button', { name: 'Schimbă contul' })).toBeEnabled()
  expect(screen.queryByText(/^la \/login/)).not.toBeInTheDocument()
})

test('coming back to the page reads the link again instead of reusing the old answer', async () => {
  getLink.mockResolvedValueOnce(link({ place: 'course_hero' }))
  getLink.mockResolvedValueOnce(link({ place: 'course_hero', status: 'used', targetName: null }))
  vi.mocked(schimbaPozaOferta).mockResolvedValue('path')
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  const tree = () => (
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[`/incarca-poze/${LINK_ID}`]}>
        <Routes>
          <Route path="/incarca-poze/:linkId" element={<PhotoUploadPage />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>
  )
  const user = userEvent.setup()
  const first = render(tree())
  await user.upload(await screen.findByLabelText('Poza principală a cursului'), photo())
  await screen.findByText('Gata. Întoarce-te în conversația cu asistentul.')
  first.unmount()
  await new Promise((resolve) => setTimeout(resolve, 0))

  render(tree())

  expect(await screen.findByRole('alert')).toHaveTextContent('Linkul a fost deja folosit')
  expect(screen.queryByLabelText('Poza principală a cursului')).not.toBeInTheDocument()
  expect(getLink).toHaveBeenCalledTimes(2)
})

import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { toast } from 'sonner'

import PhotoUploadPage from './PhotoUploadPage'
import { MESAJ_NU_E_POZA, PozaNerecunoscuta } from '@/lib/image-signature'
import { contentFor } from '@/test/image-files'
import { RequireAuth } from '@/routes/guards'
import { signOut } from '@/api/auth'
import { adaugaPozeGalerie, getPozeGalerie } from '@/api/photo-gallery'
import {
  OLD_FILE_LEFT,
  SavePhotoError,
  getPhotoUploadLink,
  markPhotoUploadLinkUsed,
  savePhotoToUploadLink,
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
  savePhotoToUploadLink: vi.fn(),
}))
vi.mock('@/api/photo-gallery', async (original) => ({
  ...(await original<typeof import('@/api/photo-gallery')>()),
  getPozeGalerie: vi.fn(),
  adaugaPozeGalerie: vi.fn(),
}))

const getLink = vi.mocked(getPhotoUploadLink)
const markUsed = vi.mocked(markPhotoUploadLinkUsed)
const save = vi.mocked(savePhotoToUploadLink)
const SINGLE_SAVED = { path: 'p.jpg', photoId: null, linkUsed: true }
const GALLERY_SAVED = { path: 'g.jpg', photoId: 'photo-1', linkUsed: false }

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
  return render(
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
  return new File([contentFor(type)], name, { type })
}

function textNamedJpg(name = 'notite.jpg') {
  return new File(['doar text, nu e poză'], name, { type: 'image/jpeg' })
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
  save.mockResolvedValue(GALLERY_SAVED)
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
  const a = photo('a.jpg')
  const b = photo('b.jpg')
  await user.click(screen.getByRole('checkbox'))
  await user.upload(input, [a, b])

  expect(
    (await screen.findByText('Gata. Întoarce-te în conversația cu asistentul.')).closest('p'),
  ).toHaveAttribute('role', 'status')
  const target = { id: LINK_ID, place: 'course_gallery', targetId: COURSE_ID }
  expect(save).toHaveBeenNthCalledWith(1, target, a, { consent: true })
  expect(save).toHaveBeenNthCalledWith(2, target, b, { consent: true })
  expect(adaugaPozeGalerie).not.toHaveBeenCalled()
  expect(toast.success).toHaveBeenCalledWith('2 poze adăugate.')
  expect(markUsed).toHaveBeenCalledTimes(1)
  expect(markUsed).toHaveBeenCalledWith(LINK_ID)

  expect(screen.queryByRole('button', { name: 'Adaugă poze' })).not.toBeInTheDocument()
  expect(screen.queryByRole('checkbox')).not.toBeInTheDocument()
  expect(markUsed).toHaveBeenCalledTimes(1)
})

test('gallery link: a rejected upload does not mark the link used', async () => {
  getLink.mockResolvedValue(link({ place: 'camp_gallery' }))
  save.mockRejectedValue({
    statusCode: '413',
    message: 'The object exceeded the maximum allowed size',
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

test('course hero link: one save consumes the link, no separate close', async () => {
  getLink.mockResolvedValue(link({ place: 'course_hero' }))
  save.mockResolvedValue(SINGLE_SAVED)
  const user = userEvent.setup()
  renderPage()

  const file = photo()
  await user.upload(await screen.findByLabelText('Poza principală a cursului'), file)

  expect(
    await screen.findByText('Gata. Întoarce-te în conversația cu asistentul.'),
  ).toBeInTheDocument()
  expect(save).toHaveBeenCalledWith(
    { id: LINK_ID, place: 'course_hero', targetId: COURSE_ID },
    file,
  )
  expect(markUsed).not.toHaveBeenCalled()
  expect(screen.queryByLabelText('Poza principală a cursului')).not.toBeInTheDocument()
  expect(document.querySelector('img[src="blob:x"]')).toBeInTheDocument()
})

test('hero: a replaced file left in storage shows a notice next to the success', async () => {
  getLink.mockResolvedValue(link({ place: 'course_hero' }))
  save.mockResolvedValue({ ...SINGLE_SAVED, warning: OLD_FILE_LEFT })
  const user = userEvent.setup()
  renderPage()

  await user.upload(await screen.findByLabelText('Poza principală a cursului'), photo())

  expect(
    await screen.findByText('Gata. Întoarce-te în conversația cu asistentul.'),
  ).toBeInTheDocument()
  expect(screen.getByText(OLD_FILE_LEFT).closest('p')).toHaveAttribute('role', 'status')
  expect(screen.queryByRole('alert')).not.toBeInTheDocument()
})

test('gallery: adding waits for the real photo count', async () => {
  getLink.mockResolvedValue(link())
  vi.mocked(getPozeGalerie).mockReturnValue(new Promise(() => {}))
  const user = userEvent.setup()
  renderPage()

  await user.click(await screen.findByRole('checkbox'))

  expect(screen.getByRole('button', { name: 'Adaugă poze' })).toBeDisabled()
  expect(screen.getByText('Se numără pozele…')).toBeInTheDocument()
  expect(screen.queryByText('0 din 12 poze')).not.toBeInTheDocument()
  await user.upload(document.querySelector('input[type="file"]') as HTMLInputElement, photo())
  expect(save).not.toHaveBeenCalled()
})

test('gallery: a failed count keeps adding off', async () => {
  getLink.mockResolvedValue(link())
  vi.mocked(getPozeGalerie).mockRejectedValue(new Error('offline'))
  const user = userEvent.setup()
  renderPage()

  await user.click(await screen.findByRole('checkbox'))

  expect(await screen.findByText('Nu am putut încărca pozele.')).toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'Adaugă poze' })).toBeDisabled()
})

test('a file that is too large shows why and keeps the link unused', async () => {
  getLink.mockResolvedValue(link({ place: 'activity_hero' }))
  save.mockRejectedValue({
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

test.each([
  ['too_large', 'Poza e prea mare și nu am putut-o micșora. Alege altă poză.'],
  ['bad_type', 'Formatul pozei nu e acceptat. Alege o poză JPG, PNG sau WebP.'],
] as const)('hero: Storage refusal %s shows its own reason', async (code, message) => {
  getLink.mockResolvedValue(link({ place: 'course_hero' }))
  save.mockRejectedValue(new SavePhotoError(message, code))
  const user = userEvent.setup()
  renderPage()

  await user.upload(await screen.findByLabelText('Poza principală a cursului'), photo())

  expect(await screen.findByRole('alert')).toHaveTextContent(message)
  expect(markUsed).not.toHaveBeenCalled()
})

test('hero and club cover: a text file named .jpg is refused before saving, the link stays open', async () => {
  for (const place of ['course_hero', 'club_hero'] as const) {
    getLink.mockResolvedValue(
      link({ place, targetId: place === 'club_hero' ? 'club-1' : COURSE_ID }),
    )
    const user = userEvent.setup({ applyAccept: false })
    const view = renderPage()
    const label = place === 'club_hero' ? 'Coperta clubului' : 'Poza principală a cursului'

    await user.upload(await screen.findByLabelText(label), textNamedJpg())

    await waitFor(() => expect(toast.error).toHaveBeenCalledWith(MESAJ_NU_E_POZA))
    expect(save).not.toHaveBeenCalled()
    expect(markUsed).not.toHaveBeenCalled()
    expect(screen.queryByText(/Gata\./)).not.toBeInTheDocument()
    expect(screen.getByLabelText(label)).toBeInTheDocument()
    view.unmount()
    vi.clearAllMocks()
  }
})

test('gallery: a text file named .jpg is refused with the #495 message, nothing closes the link', async () => {
  getLink.mockResolvedValue(link({ place: 'camp_gallery' }))
  save.mockRejectedValue(new PozaNerecunoscuta())
  const user = userEvent.setup({ applyAccept: false })
  renderPage()

  await user.click(await screen.findByRole('checkbox'))
  await user.upload(
    document.querySelector('input[type="file"]') as HTMLInputElement,
    textNamedJpg('fals.jpg'),
  )

  await waitFor(() => expect(toast.error).toHaveBeenCalledWith(`fals.jpg: ${MESAJ_NU_E_POZA}`))
  expect(markUsed).not.toHaveBeenCalled()
  expect(screen.queryByText(/Gata\./)).not.toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'Adaugă poze' })).toBeEnabled()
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
  expect(save).not.toHaveBeenCalled()
  expect(markUsed).not.toHaveBeenCalled()
})

test('club logo link uploads to the club and links to the club profile', async () => {
  auth.user = { ...COACH, id: 'club-user', role: 'CLUB' }
  getLink.mockResolvedValue(
    link({ place: 'club_logo', targetId: 'club-1', targetName: 'CS Delfinul' }),
  )
  save.mockResolvedValue(SINGLE_SAVED)
  const user = userEvent.setup()
  renderPage()

  const file = photo()
  await user.upload(await screen.findByLabelText('Logoul clubului'), file)

  await screen.findByText('Gata. Întoarce-te în conversația cu asistentul.')
  expect(save).toHaveBeenCalledWith({ id: LINK_ID, place: 'club_logo', targetId: 'club-1' }, file)
  expect(screen.getByRole('link', { name: 'Deschide pagina de editare' })).toHaveAttribute(
    'href',
    '/club/profile',
  )
})

test('profile photo link names the place and saves through the link', async () => {
  getLink.mockResolvedValue(link({ place: 'profile_photo', targetId: 'coach-1', targetName: null }))
  save.mockResolvedValue(SINGLE_SAVED)
  const user = userEvent.setup()
  renderPage()

  expect(await screen.findByRole('heading', { name: 'Poza ta de profil' })).toBeInTheDocument()
  const file = photo()
  await user.upload(screen.getByLabelText('Poza ta de profil', { selector: 'input' }), file)
  await screen.findByText('Gata. Întoarce-te în conversația cu asistentul.')
  expect(save).toHaveBeenCalledWith(
    { id: LINK_ID, place: 'profile_photo', targetId: 'coach-1' },
    file,
  )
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
  expect(save).not.toHaveBeenCalled()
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
  expect(save).not.toHaveBeenCalled()
})

test('after an upload, expiry keeps the success and removes the picker', async () => {
  getLink.mockResolvedValue(link({ place: 'course_hero', expiresAt: SOON }))
  save.mockResolvedValue(SINGLE_SAVED)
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

test('gallery: success shows only after the link is closed, and closing can be retried alone', async () => {
  getLink.mockResolvedValue(link())
  save.mockResolvedValue(GALLERY_SAVED)
  markUsed.mockRejectedValueOnce(new Error('offline')).mockResolvedValueOnce(true)
  const user = userEvent.setup()
  renderPage()

  await user.click(await screen.findByRole('checkbox'))
  await user.upload(document.querySelector('input[type="file"]') as HTMLInputElement, photo())

  expect(await screen.findByRole('alert')).toHaveTextContent(
    'Poza e salvată, dar nu am putut închide linkul.',
  )
  expect(screen.queryByText(/Gata\./)).not.toBeInTheDocument()

  await user.click(screen.getByRole('button', { name: 'Reîncearcă' }))

  expect(
    await screen.findByText('Gata. Întoarce-te în conversația cu asistentul.'),
  ).toBeInTheDocument()
  expect(markUsed).toHaveBeenCalledTimes(2)
  expect(save).toHaveBeenCalledTimes(1)
})

test.each([
  ['link_used', 'Linkul a fost deja folosit'],
  ['link_expired', 'Linkul a expirat'],
] as const)('hero: the database answer %s switches the page to that state', async (code, title) => {
  getLink.mockResolvedValue(link({ place: 'course_hero' }))
  save.mockRejectedValue(new SavePhotoError('Mesaj din baza de date', code))
  const user = userEvent.setup()
  renderPage()

  await user.upload(await screen.findByLabelText('Poza principală a cursului'), photo())

  expect(await screen.findByRole('alert')).toHaveTextContent(title)
  expect(screen.queryByLabelText('Poza principală a cursului')).not.toBeInTheDocument()
  expect(markUsed).not.toHaveBeenCalled()
})

test('hero: a save error shows its Romanian message and the field stays usable', async () => {
  getLink.mockResolvedValue(link({ place: 'club_hero', targetId: 'club-1' }))
  save.mockRejectedValue(
    new SavePhotoError('Poza nu a putut fi salvată. Încearcă din nou.', 'failed'),
  )
  const user = userEvent.setup()
  renderPage()

  await user.upload(await screen.findByLabelText('Coperta clubului'), photo())

  expect(await screen.findByRole('alert')).toHaveTextContent(
    'Poza nu a putut fi salvată. Încearcă din nou.',
  )
  expect(screen.getByLabelText('Coperta clubului')).toBeInTheDocument()
  expect(markUsed).not.toHaveBeenCalled()
})

test('gallery: a link closed mid-batch stops the batch and shows why', async () => {
  getLink.mockResolvedValue(link())
  save
    .mockResolvedValueOnce(GALLERY_SAVED)
    .mockRejectedValueOnce(new SavePhotoError('Linkul a fost deja folosit.', 'link_used'))
  const user = userEvent.setup()
  renderPage()

  await user.click(await screen.findByRole('checkbox'))
  await user.upload(document.querySelector('input[type="file"]') as HTMLInputElement, [
    photo('a.jpg'),
    photo('b.jpg'),
    photo('c.jpg'),
  ])

  expect(await screen.findByRole('alert')).toHaveTextContent('Linkul a fost deja folosit')
  expect(save).toHaveBeenCalledTimes(2)
  expect(markUsed).not.toHaveBeenCalled()
})

test('gallery: photos past 12 are refused once, without uploading them', async () => {
  getLink.mockResolvedValue(link())
  vi.mocked(getPozeGalerie).mockResolvedValue(
    Array.from({ length: 11 }, (_, i) => ({
      id: `p${i}`,
      storage_path: `${COURSE_ID}/gallery/p${i}.jpg`,
      display_order: i,
      caption: null,
      url: `https://example.test/p${i}.jpg`,
    })),
  )
  save.mockResolvedValue(GALLERY_SAVED)
  const user = userEvent.setup()
  renderPage()

  await user.click(await screen.findByRole('checkbox'))
  await user.upload(document.querySelector('input[type="file"]') as HTMLInputElement, [
    photo('a.jpg'),
    photo('b.jpg'),
    photo('c.jpg'),
  ])

  await waitFor(() =>
    expect(toast.error).toHaveBeenCalledWith(
      'Galeria are deja 12 poze. Șterge una ca să adaugi alta.',
    ),
  )
  expect(toast.error).toHaveBeenCalledTimes(1)
  expect(save).toHaveBeenCalledTimes(1)
  expect(markUsed).toHaveBeenCalledTimes(1)
})

test('gallery: gallery_full from the database is shown once and stops the batch', async () => {
  getLink.mockResolvedValue(link())
  save.mockRejectedValue(new SavePhotoError('Galeria e plină.', 'gallery_full'))
  const user = userEvent.setup()
  renderPage()

  await user.click(await screen.findByRole('checkbox'))
  await user.upload(document.querySelector('input[type="file"]') as HTMLInputElement, [
    photo('a.jpg'),
    photo('b.jpg'),
  ])

  await waitFor(() =>
    expect(toast.error).toHaveBeenCalledWith(
      'Galeria are deja 12 poze. Șterge una ca să adaugi alta.',
    ),
  )
  expect(save).toHaveBeenCalledTimes(1)
  expect(markUsed).not.toHaveBeenCalled()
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
  save.mockResolvedValue(SINGLE_SAVED)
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

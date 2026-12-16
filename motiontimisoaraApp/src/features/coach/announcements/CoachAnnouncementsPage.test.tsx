import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { vi } from 'vitest'

import CoachAnnouncementsPage from './CoachAnnouncementsPage'
import { getMyCourses, type CoachCourse } from '@/api/coach'
import {
  createCourseAnnouncement,
  getCoachAnnouncements,
  type CoachAnnouncement,
} from '@/api/coach-announcements'
import { incarcaAtasamente } from '@/api/attachments'
import { pregatesteFisiere } from '@/lib/media'
import { selectMenuOptionLabels } from '@/test/select-menu'

vi.mock('@/api/coach', () => ({ getMyCourses: vi.fn() }))
vi.mock('@/api/coach-announcements', () => ({
  getCoachAnnouncements: vi.fn(),
  createCourseAnnouncement: vi.fn(),
  setCourseAnnouncementPinned: vi.fn(),
  deleteCourseAnnouncement: vi.fn(),
}))
vi.mock('@/api/attachments', () => ({
  getAtasamente: vi.fn().mockResolvedValue({}),
  incarcaAtasamente: vi.fn(),
  stergeFisiereleAnuntului: vi.fn(),
}))
vi.mock('@/lib/media', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/media')>()),
  pregatesteFisiere: vi.fn(),
}))

const courses = [
  { id: 'c1', name: 'Înot începători', active: true },
  { id: 'c2', name: 'Atletism', active: true },
] as CoachCourse[]

const row = (over: Partial<CoachAnnouncement>): CoachAnnouncement => ({
  id: crypto.randomUUID(),
  source: 'coach',
  courseId: 'c1',
  title: null,
  content: 'Joi ne vedem la bazinul mic',
  pinned: false,
  priority: null,
  clubName: null,
  createdAt: '2026-10-10T10:00:00Z',
  ...over,
})

function renderPage() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter>
        <CoachAnnouncementsPage />
      </MemoryRouter>
    </QueryClientProvider>,
  )
}

test('the form opens from Anunț nou and lists only active courses', async () => {
  vi.mocked(getMyCourses).mockResolvedValue([
    ...courses,
    { id: 'c3', name: 'Curs oprit', active: false } as CoachCourse,
  ])
  vi.mocked(getCoachAnnouncements).mockResolvedValue([])
  renderPage()
  expect(await screen.findByText('Niciun anunț încă.')).toBeInTheDocument()
  expect(screen.queryByRole('heading', { name: 'Anunț nou' })).not.toBeInTheDocument()
  await userEvent.click(screen.getByRole('button', { name: /Anunț nou/ }))
  const select = screen.getByLabelText('Cursul')
  expect(await selectMenuOptionLabels(select)).toEqual([
    'Alege cursul',
    'Înot începători',
    'Atletism',
  ])
  await userEvent.click(screen.getByRole('button', { name: 'Publică' }))
  expect(await screen.findByText('Alege cursul', { selector: 'p' })).toBeInTheDocument()
  await userEvent.click(screen.getByRole('button', { name: 'Anulează' }))
  expect(screen.queryByLabelText('Cursul')).not.toBeInTheDocument()
})

test('club announcements are marked and read-only; own ones can be pinned and deleted', async () => {
  vi.mocked(getMyCourses).mockResolvedValue(courses)
  vi.mocked(getCoachAnnouncements).mockResolvedValue([
    row({}),
    row({ source: 'club', courseId: 'c2', title: 'Taxa pe noiembrie', clubName: 'CS Motion' }),
  ])
  renderPage()
  const club = (await screen.findByRole('heading', { name: 'Taxa pe noiembrie' })).closest(
    'article',
  )!
  expect(within(club).getByText('De la club')).toBeInTheDocument()
  expect(within(club).queryByRole('button', { name: /Șterge/ })).not.toBeInTheDocument()
  const own = screen.getByRole('heading', { name: 'Înot începători' }).closest('article')!
  expect(within(own).getByRole('button', { name: /Fixează sus/ })).toBeInTheDocument()
  expect(within(own).getByRole('button', { name: /Șterge/ })).toBeInTheDocument()
})

test('source pills filter and Arată încă pages by 15', async () => {
  vi.mocked(getMyCourses).mockResolvedValue(courses)
  vi.mocked(getCoachAnnouncements).mockResolvedValue([
    ...Array.from({ length: 20 }, () => row({})),
    row({ source: 'club', title: 'Echipament', clubName: 'CS Motion' }),
  ])
  renderPage()
  expect(await screen.findByText('Vezi 15 din 21')).toBeInTheDocument()
  await userEvent.click(screen.getByRole('button', { name: 'Arată încă 6' }))
  expect(screen.queryByText(/Vezi \d+ din/)).not.toBeInTheDocument()
  await userEvent.click(screen.getByRole('button', { name: /De la club/ }))
  expect(screen.getByText('1 din 21')).toBeInTheDocument()
  expect(screen.getAllByRole('article')).toHaveLength(1)
})

test('the coach can publish only after the selected photo is ready', async () => {
  vi.mocked(getMyCourses).mockResolvedValue([courses[0]])
  vi.mocked(getCoachAnnouncements).mockResolvedValue([])
  const announcement = row({ id: 'media-announcement' })
  vi.mocked(createCourseAnnouncement).mockResolvedValueOnce(announcement)
  let finish!: (result: Awaited<ReturnType<typeof pregatesteFisiere>>) => void
  vi.mocked(pregatesteFisiere).mockReturnValueOnce(
    new Promise((resolve) => {
      finish = resolve
    }),
  )
  const image = new File(['photo'], 'bazin.jpg', { type: 'image/jpeg' })
  const attachment = {
    fel: 'IMAGE' as const,
    continut: image,
    numeOriginal: image.name,
    contentType: image.type,
  }
  const user = userEvent.setup()

  renderPage()
  await user.click(await screen.findByRole('button', { name: /Anunț nou/ }))
  await user.type(screen.getByLabelText('Ce s-a întâmplat sau ce urmează'), announcement.content)
  await user.upload(screen.getByLabelText('Alege poze sau filmare'), image)

  expect(screen.getByText('Se pregătesc fișierele…')).toBeVisible()
  const publish = screen.getByRole('button', { name: 'Publică' })
  expect(publish).toBeDisabled()
  fireEvent.submit(publish.closest('form')!)
  expect(createCourseAnnouncement).not.toHaveBeenCalled()

  finish({ pregatite: [attachment], refuzate: [] })
  await waitFor(() => expect(publish).toBeEnabled())
  await user.click(publish)
  await waitFor(() =>
    expect(incarcaAtasamente).toHaveBeenCalledWith(announcement.id, [attachment], 'coach'),
  )
})

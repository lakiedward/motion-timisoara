import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { beforeEach, expect, test, vi } from 'vitest'

import ClubCoachesPage from './ClubCoachesPage'

const mocks = vi.hoisted(() => ({
  getMyClub: vi.fn(),
  getCoaches: vi.fn(),
  getCodes: vi.fn(),
  generate: vi.fn(),
  deleteCode: vi.fn(),
  createCoach: vi.fn(),
  removeCoach: vi.fn(),
  getHead: vi.fn(),
  setHead: vi.fn(),
}))
vi.mock('@/api/club-team', async (original) => ({
  ...(await original<typeof import('@/api/club-team')>()),
  getClubHeadCoachId: mocks.getHead,
  setClubHeadCoach: mocks.setHead,
}))
vi.mock('@/api/club', async (original) => ({
  ...(await original<typeof import('@/api/club')>()),
  getMyClub: mocks.getMyClub,
  getClubCoaches: mocks.getCoaches,
  getClubCodes: mocks.getCodes,
  generateClubCode: mocks.generate,
  deleteClubCode: mocks.deleteCode,
  createManagedCoach: mocks.createCoach,
  removeClubCoach: mocks.removeCoach,
}))
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }))

const coach = {
  coach_profile_id: 'cp-1',
  name: 'Andrei Popescu',
  email: 'andrei@exemplu.ro',
  photo_storage_path: null,
}
const code = (over: Record<string, unknown>) => ({
  id: 'k1',
  club_id: 'club-1',
  code: 'ABCD-EF23',
  created_at: '2026-10-01T10:00:00Z',
  created_by_user_id: 'u',
  current_uses: 0,
  max_uses: 1,
  expires_at: null,
  notes: null,
  ...over,
})

function renderPage() {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  })
  return render(
    <QueryClientProvider client={client}>
      <ClubCoachesPage />
    </QueryClientProvider>,
  )
}

beforeEach(() => {
  vi.clearAllMocks()
  mocks.getMyClub.mockResolvedValue({ id: 'club-1' })
  mocks.getCoaches.mockResolvedValue([coach])
  mocks.getCodes.mockResolvedValue([])
  mocks.getHead.mockResolvedValue(null)
  mocks.setHead.mockResolvedValue(undefined)
  mocks.generate.mockResolvedValue('NEWC-0DE2')
  mocks.createCoach.mockResolvedValue({
    userId: 'n',
    email: 'ioana@exemplu.ro',
    tempPassword: 'Tmp-1',
  })
  Object.defineProperty(navigator, 'clipboard', {
    configurable: true,
    value: { writeText: vi.fn().mockResolvedValue(undefined) },
  })
})

test('coach cards expose a named, touch-sized removal that asks for confirmation', async () => {
  renderPage()
  const remove = await screen.findByRole('button', { name: 'Elimină antrenorul Andrei Popescu' })
  expect(remove.className).toContain('min-h-touch-target')
  expect(remove.className).toContain('min-w-touch-target')
  fireEvent.click(remove)
  const dialog = await screen.findByRole('alertdialog', {
    name: 'Elimini antrenorul Andrei Popescu din club?',
  })
  expect(within(dialog).getByRole('button', { name: 'Anulează' })).toHaveFocus()
  fireEvent.click(within(dialog).getByRole('button', { name: 'Anulează' }))
  await waitFor(() => expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument())
  expect(mocks.removeCoach).not.toHaveBeenCalled()
})

test('confirming the dialog removes the coach and closes it', async () => {
  mocks.removeCoach.mockResolvedValue(undefined)
  renderPage()
  fireEvent.click(await screen.findByRole('button', { name: 'Elimină antrenorul Andrei Popescu' }))
  const dialog = await screen.findByRole('alertdialog')
  fireEvent.click(within(dialog).getByRole('button', { name: 'Elimină' }))
  await waitFor(() => expect(mocks.removeCoach).toHaveBeenCalledWith('club-1', 'cp-1'))
  await waitFor(() => expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument())
})

test('a failed coach list shows an error with retry instead of the empty message', async () => {
  mocks.getCoaches.mockRejectedValueOnce(new Error('boom')).mockResolvedValueOnce([coach])
  renderPage()
  const alert = await screen.findByText('Nu am putut încărca antrenorii clubului.')
  expect(screen.queryByText(/Niciun antrenor în club/)).toBeNull()
  fireEvent.click(within(alert.parentElement!).getByRole('button', { name: 'Reîncearcă' }))
  expect(await screen.findByText('Andrei Popescu')).toBeVisible()
})

test('a failed club read shows an error with retry instead of a skeleton', async () => {
  mocks.getMyClub.mockRejectedValueOnce(new Error('boom')).mockResolvedValueOnce({ id: 'club-1' })
  renderPage()
  const alert = await screen.findByText('Nu am putut încărca clubul.')
  expect(screen.queryByText('Antrenori')).toBeNull()
  fireEvent.click(within(alert.parentElement!).getByRole('button', { name: 'Reîncearcă' }))
  expect(await screen.findByText('Andrei Popescu')).toBeVisible()
})

test('an empty club shows the empty message', async () => {
  mocks.getCoaches.mockResolvedValue([])
  renderPage()
  expect(await screen.findByText(/Niciun antrenor în club/)).toBeVisible()
})

test('the direct form opens from its toggle and moves focus to the first name', async () => {
  renderPage()
  await screen.findByText('Andrei Popescu')
  const heading = screen.getByRole('heading', { name: 'Adaugă antrenor direct' })
  expect(heading.closest('[data-slot="card"]')).not.toBeNull()
  expect(screen.queryByRole('button', { name: /Creează antrenor/ })).toBeNull()
  const toggle = screen.getByRole('button', { name: 'Adaugă antrenor' })
  expect(toggle).toHaveAttribute('aria-expanded', 'false')
  fireEvent.click(toggle)
  await waitFor(() => expect(screen.getByLabelText(/^Prenume/)).toHaveFocus())
  expect(screen.getByText(/sunt obligatorii/)).toBeVisible()
  fireEvent.click(screen.getByRole('button', { name: 'Închide formularul' }))
  expect(screen.getByRole('button', { name: 'Adaugă antrenor' })).toHaveFocus()
})

async function openForm() {
  renderPage()
  await screen.findByText('Andrei Popescu')
  fireEvent.click(screen.getByRole('button', { name: 'Adaugă antrenor' }))
}

function fillForm() {
  fireEvent.change(screen.getByLabelText(/^Prenume/), { target: { value: 'Ioana' } })
  fireEvent.change(screen.getByLabelText(/^Nume/), { target: { value: 'Marin' } })
  fireEvent.change(screen.getByLabelText(/^Email/), { target: { value: 'ioana@exemplu.ro' } })
}

test('the direct form uses first and last name and links errors to fields', async () => {
  await openForm()
  fireEvent.click(screen.getByRole('button', { name: /Creează antrenor/ }))
  const first = screen.getByLabelText(/^Prenume/)
  await waitFor(() => expect(first).toHaveAttribute('aria-invalid', 'true'))
  expect(first.getAttribute('aria-describedby')).toBe('coach-firstName-error')
  expect(document.getElementById('coach-firstName-error')).toHaveTextContent('Minim 2 caractere')
  expect(first.className).toContain('min-h-touch-target')

  fillForm()
  fireEvent.click(screen.getByRole('button', { name: /Creează antrenor/ }))
  await waitFor(() =>
    expect(mocks.createCoach).toHaveBeenCalledWith({
      name: 'Ioana Marin',
      email: 'ioana@exemplu.ro',
      phone: undefined,
    }),
  )
  expect(await screen.findByRole('button', { name: 'Copiază parola temporară' })).toBeVisible()
  expect(screen.getByText('Tmp-1')).toBeVisible()
  expect(screen.getByLabelText(/^Prenume/)).toHaveValue('')
  await waitFor(() => expect(mocks.getCoaches).toHaveBeenCalledTimes(2))
})

test('a failed creation keeps the server message under the button and the typed data', async () => {
  mocks.createCoach.mockRejectedValue(new Error('Există deja un cont cu acest email.'))
  await openForm()
  fillForm()
  fireEvent.click(screen.getByRole('button', { name: /Creează antrenor/ }))
  expect(await screen.findByRole('alert')).toHaveTextContent('Există deja un cont cu acest email.')
  expect(screen.getByLabelText(/^Email/)).toHaveValue('ioana@exemplu.ro')
})

test('creation disables the fields and a double click creates one account', async () => {
  let finish: (value: unknown) => void = () => {}
  mocks.createCoach.mockReturnValue(new Promise((resolve) => (finish = resolve)))
  await openForm()
  fillForm()
  const submit = screen.getByRole('button', { name: /Creează antrenor/ })
  fireEvent.click(submit)
  fireEvent.click(submit)
  expect(await screen.findByRole('button', { name: /Se creează/ })).toBeDisabled()
  expect(screen.getByLabelText(/^Email/)).toBeDisabled()
  expect(mocks.createCoach).toHaveBeenCalledTimes(1)
  finish({ userId: 'n', email: 'ioana@exemplu.ro', tempPassword: 'Tmp-1' })
  expect(await screen.findByText('Tmp-1')).toBeVisible()
})

test('the account details button copies the email and temporary password together', async () => {
  await openForm()
  fillForm()
  fireEvent.click(screen.getByRole('button', { name: /Creează antrenor/ }))
  fireEvent.click(await screen.findByRole('button', { name: /Copiază datele de cont/ }))
  await waitFor(() =>
    expect(navigator.clipboard.writeText).toHaveBeenCalledWith(
      'Email: ioana@exemplu.ro\nParolă temporară: Tmp-1',
    ),
  )
  expect(await screen.findByText('Emailul și parola temporară au fost copiate.')).toBeVisible()
})

test('the toggle stays disabled until the club is loaded', async () => {
  mocks.getMyClub.mockReturnValue(new Promise(() => {}))
  renderPage()
  expect(screen.getByRole('button', { name: 'Adaugă antrenor' })).toBeDisabled()
})

test('club codes show status, uses and expiry, with named actions', async () => {
  mocks.getCodes.mockResolvedValue([
    code({ id: 'a', code: 'ACTV-0001' }),
    code({ id: 'b', code: 'USED-0002', current_uses: 1 }),
    code({ id: 'c', code: 'EXPR-0003', expires_at: '2000-01-01T10:00:00Z' }),
  ])
  renderPage()
  expect(await screen.findByText('ACTV-0001')).toBeVisible()
  expect(screen.getByText('Activ')).toBeVisible()
  expect(screen.getByText('Folosit')).toBeVisible()
  expect(screen.getAllByText('Expirat')[0]).toBeVisible()
  expect(screen.getByText(/A expirat pe/)).toBeVisible()
  expect(screen.getAllByText(/Utilizări: \d\/1/)).toHaveLength(3)
  expect(screen.getByRole('button', { name: 'Copiază codul invitație 1' })).toBeVisible()
  expect(screen.getByRole('button', { name: 'Șterge codul invitație 3' })).toBeVisible()
})

test('generating a club code passes the club, max uses and expiry and shows the new code', async () => {
  renderPage()
  expect(
    await screen.findByText('Niciun cod. Generează unul pentru a invita un antrenor.'),
  ).toBeVisible()
  fireEvent.click(screen.getByRole('button', { name: 'Cod nou' }))
  fireEvent.change(screen.getByLabelText('Număr maxim de utilizări'), { target: { value: '3' } })
  fireEvent.click(screen.getByRole('button', { name: /Generează cod/ }))
  await waitFor(() => expect(mocks.generate).toHaveBeenCalledWith('club-1', 3, null))
  expect(await screen.findByText('NEWC-0DE2')).toBeVisible()
})

test('a failed code list shows retry', async () => {
  mocks.getCodes.mockRejectedValue(new Error('boom'))
  renderPage()
  expect(await screen.findByText('Nu am putut încărca codurile.')).toBeVisible()
})

test('the club marks a coach as founder and can remove the mark', async () => {
  mocks.getHead.mockResolvedValueOnce(null).mockResolvedValue('cp-1')
  renderPage()
  fireEvent.click(await screen.findByRole('button', { name: 'Marchează ca fondator' }))
  await waitFor(() => expect(mocks.setHead).toHaveBeenCalledWith('club-1', 'cp-1'))
  expect(await screen.findByText('Fondator')).toBeVisible()
  fireEvent.click(screen.getByRole('button', { name: 'Scoate marcajul' }))
  await waitFor(() => expect(mocks.setHead).toHaveBeenLastCalledWith('club-1', null))
})

test('the invite link is created for one use and 14 days and shared with the club name', async () => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date('2026-12-15T10:00:00.000Z'))
  const share = vi.fn().mockResolvedValue(undefined)
  Object.defineProperty(navigator, 'share', { configurable: true, value: share })
  mocks.getMyClub.mockResolvedValue({ id: 'club-1', name: 'Triatlon Team Timișoara' })
  try {
    renderPage()
    const create = await screen.findByRole('button', { name: 'Creează link de invitație' })
    await waitFor(() => expect(create).toBeEnabled())
    fireEvent.click(create)
    const message = `Ai primit invitație să te înscrii în Motion România ca antrenor la clubul Triatlon Team Timișoara. Deschide linkul: ${window.location.origin}/invitatie/NEWC-0DE2`
    expect(await screen.findByTestId('club-invite-message')).toHaveTextContent(message)
    expect(mocks.generate).toHaveBeenCalledWith('club-1', 1, '2026-12-29T10:00:00.000Z')
    fireEvent.click(screen.getByRole('button', { name: 'Trimite' }))
    await waitFor(() => expect(share).toHaveBeenCalledWith({ text: message }))
  } finally {
    vi.useRealTimers()
    Object.defineProperty(navigator, 'share', { configurable: true, value: undefined })
  }
})

test('without a share sheet the invite message is copied with a hint', async () => {
  Object.defineProperty(navigator, 'share', { configurable: true, value: undefined })
  mocks.getMyClub.mockResolvedValue({ id: 'club-1', name: 'Club Test' })
  renderPage()
  const create = await screen.findByRole('button', { name: 'Creează link de invitație' })
  await waitFor(() => expect(create).toBeEnabled())
  fireEvent.click(create)
  fireEvent.click(await screen.findByRole('button', { name: 'Trimite' }))
  expect(await screen.findByText(/Mesajul a fost copiat. Lipește-l/)).toBeInTheDocument()
  expect(navigator.clipboard.writeText).toHaveBeenCalledWith(
    expect.stringContaining('/invitatie/NEWC-0DE2'),
  )
})

test('a failed invite link creation shows an error and keeps the button', async () => {
  mocks.getMyClub.mockResolvedValue({ id: 'club-1', name: 'Club Test' })
  mocks.generate.mockRejectedValueOnce(new Error('rls'))
  renderPage()
  const create = await screen.findByRole('button', { name: 'Creează link de invitație' })
  await waitFor(() => expect(create).toBeEnabled())
  fireEvent.click(create)
  expect(await screen.findByText('Nu am putut crea linkul. Încearcă din nou.')).toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'Creează link de invitație' })).toBeEnabled()
})

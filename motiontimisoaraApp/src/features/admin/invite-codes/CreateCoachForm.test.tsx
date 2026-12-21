import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { beforeEach, expect, test, vi } from 'vitest'

import CreateCoachForm from './CreateCoachForm'

const mocks = vi.hoisted(() => ({
  createCoach: vi.fn(),
  getClubs: vi.fn(),
}))
vi.mock('@/api/admin', async (original) => ({
  ...(await original<typeof import('@/api/admin')>()),
  createCoachAccount: mocks.createCoach,
  getAllClubs: mocks.getClubs,
}))

const clubs = [
  {
    id: '00000000-0000-4000-8000-0000000000a1',
    name: 'Club Sintetic',
    city: 'Timișoara',
    email: null,
  },
  { id: '00000000-0000-4000-8000-0000000000a2', name: 'Alt Club', city: null, email: null },
]

async function renderForm() {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  })
  render(
    <QueryClientProvider client={client}>
      <CreateCoachForm />
    </QueryClientProvider>,
  )
  fireEvent.click(screen.getByRole('button', { name: 'Adaugă antrenor' }))
  await waitFor(() => expect(screen.getByLabelText('Prenume')).toHaveFocus())
}

async function clubsLoaded() {
  await waitFor(() => expect(screen.queryByText('Se încarcă cluburile…')).toBeNull())
}

async function chooseClub(name: string) {
  const user = userEvent.setup()
  await user.click(screen.getByLabelText('Club (opțional)'))
  await user.click(await screen.findByRole('menuitemradio', { name }))
}

function fillCoach() {
  fireEvent.change(screen.getByLabelText('Prenume'), { target: { value: 'Antrenor' } })
  fireEvent.change(screen.getByLabelText('Nume'), { target: { value: 'Test' } })
  fireEvent.change(screen.getByLabelText('Email'), { target: { value: 'coach@example.test' } })
}

beforeEach(() => {
  vi.clearAllMocks()
  mocks.getClubs.mockResolvedValue(clubs)
})

test('club defaults to an independent coach and lists existing clubs', async () => {
  await renderForm()
  const club = screen.getByLabelText('Club (opțional)')
  expect(club).toHaveTextContent('Fără club — antrenor independent')
  await clubsLoaded()
  await userEvent.click(club)
  expect(
    screen.getByRole('menuitemradio', { name: 'Fără club — antrenor independent' }),
  ).toHaveAttribute('aria-checked', 'true')
  expect(screen.getByRole('menuitemradio', { name: 'Club Sintetic (Timișoara)' })).toBeVisible()
  expect(screen.getByRole('menuitemradio', { name: 'Alt Club' })).toBeVisible()
})

test('selected club is sent and named in the confirmation', async () => {
  mocks.createCoach.mockResolvedValue({
    userId: 'synthetic-user',
    email: 'coach@example.test',
    tempPassword: 'synthetic-only-value',
    clubId: clubs[0].id,
  })
  await renderForm()
  await clubsLoaded()
  fillCoach()
  await chooseClub('Club Sintetic (Timișoara)')
  expect(screen.getByLabelText('Club (opțional)')).toHaveTextContent('Club Sintetic (Timișoara)')
  fireEvent.click(screen.getByRole('button', { name: 'Creează antrenor' }))
  expect(await screen.findByText('Adăugat în clubul Club Sintetic.')).toBeVisible()
  expect(mocks.createCoach).toHaveBeenCalledWith({
    name: 'Antrenor Test',
    email: 'coach@example.test',
    phone: undefined,
    clubId: clubs[0].id,
  })
  expect(screen.getByLabelText('Club (opțional)')).toHaveTextContent(
    'Fără club — antrenor independent',
  )
})

test('without a club the request omits it and the confirmation says independent', async () => {
  mocks.createCoach.mockResolvedValue({
    userId: 'synthetic-user',
    email: 'coach@example.test',
    tempPassword: 'synthetic-only-value',
    clubId: null,
  })
  await renderForm()
  fillCoach()
  fireEvent.click(screen.getByRole('button', { name: 'Creează antrenor' }))
  expect(await screen.findByText('Antrenor independent, fără club.')).toBeVisible()
  expect(mocks.createCoach.mock.calls[0][0].clubId).toBeUndefined()
})

test('failed club list keeps independent creation available with a retry', async () => {
  mocks.getClubs.mockRejectedValueOnce(new Error('offline'))
  mocks.createCoach.mockResolvedValue({
    userId: 'synthetic-user',
    email: 'coach@example.test',
    tempPassword: 'synthetic-only-value',
    clubId: null,
  })
  await renderForm()
  expect(
    await screen.findByText('Lista cluburilor nu s-a încărcat. Poți crea un antrenor independent.'),
  ).toBeVisible()
  expect(screen.getByLabelText('Club (opțional)')).toHaveAccessibleDescription(
    /Lista cluburilor nu s-a încărcat/,
  )
  fillCoach()
  fireEvent.click(screen.getByRole('button', { name: 'Creează antrenor' }))
  expect(await screen.findByText('Antrenor independent, fără club.')).toBeVisible()
  fireEvent.click(screen.getByRole('button', { name: 'Reîncearcă' }))
  await waitFor(() => expect(screen.queryByText(/Lista cluburilor nu s-a încărcat/)).toBeNull())
  await clubsLoaded()
  await userEvent.click(screen.getByLabelText('Club (opțional)'))
  expect(screen.getByRole('menuitemradio', { name: 'Alt Club' })).toBeVisible()
})

test('first and last name are validated separately and sent as one full name', async () => {
  mocks.createCoach.mockResolvedValue({
    userId: 'synthetic-user',
    email: 'coach@example.test',
    tempPassword: 'synthetic-only-value',
    clubId: null,
  })
  await renderForm()
  fireEvent.change(screen.getByLabelText('Prenume'), { target: { value: 'A' } })
  fireEvent.change(screen.getByLabelText('Nume'), { target: { value: 'Popescu' } })
  fireEvent.change(screen.getByLabelText('Email'), { target: { value: 'coach@example.test' } })
  fireEvent.click(screen.getByRole('button', { name: 'Creează antrenor' }))
  expect(await screen.findByText('Minim 2 caractere')).toBeVisible()
  expect(screen.getByLabelText('Prenume')).toHaveAttribute('aria-invalid', 'true')
  expect(screen.getByLabelText('Nume')).toHaveAttribute('aria-invalid', 'false')
  expect(mocks.createCoach).not.toHaveBeenCalled()
  fireEvent.change(screen.getByLabelText('Prenume'), { target: { value: '  Ana Maria ' } })
  fireEvent.change(screen.getByLabelText('Nume'), { target: { value: ' Popescu ' } })
  fireEvent.click(screen.getByRole('button', { name: 'Creează antrenor' }))
  await screen.findByText('Antrenor independent, fără club.')
  expect(mocks.createCoach.mock.calls[0][0].name).toBe('Ana Maria Popescu')
})

test('fields are cleared after success so the same surname can be entered again', async () => {
  mocks.createCoach.mockImplementation(async (input: { email: string }) => ({
    userId: 'synthetic-user',
    email: input.email,
    tempPassword: 'synthetic-only-value',
    clubId: null,
  }))
  await renderForm()
  fillCoach()
  fireEvent.click(screen.getByRole('button', { name: 'Creează antrenor' }))
  await screen.findByText('Ultimul antrenor creat: coach@example.test')
  expect(screen.getByLabelText('Prenume')).toHaveValue('')
  expect(screen.getByLabelText('Nume')).toHaveValue('')
  expect(screen.getByLabelText('Email')).toHaveValue('')
  fireEvent.change(screen.getByLabelText('Prenume'), { target: { value: 'Ion' } })
  fireEvent.change(screen.getByLabelText('Nume'), { target: { value: 'Test' } })
  fireEvent.change(screen.getByLabelText('Email'), { target: { value: 'second@example.test' } })
  fireEvent.click(screen.getByRole('button', { name: 'Creează antrenor' }))
  await screen.findByText('Ultimul antrenor creat: second@example.test')
  expect(mocks.createCoach.mock.calls[1][0].name).toBe('Ion Test')
})

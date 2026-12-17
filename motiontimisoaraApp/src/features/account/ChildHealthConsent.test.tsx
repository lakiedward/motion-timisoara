import { vi } from 'vitest'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { createMemoryRouter, MemoryRouter, RouterProvider } from 'react-router-dom'
import { toast } from 'sonner'

import ChildFormPage from './ChildFormPage'
import ChildrenPage from './ChildrenPage'
import { ParticipantRows } from '@/features/camps/enrolled/ParticipantRows'
import type { CopilInscris } from '@/api/camp-enrolled'
import {
  createChild,
  getChild,
  getMyChildHealthPending,
  getMyChildren,
  getMyEnrollments,
  setChildHealthConsent,
  updateChild,
} from '@/api/account'

vi.mock('@/api/account', () => ({
  childAge: () => 10,
  deleteChild: vi.fn(),
  getMyChildren: vi.fn(),
  getMyEnrollments: vi.fn(),
  getChild: vi.fn(),
  createChild: vi.fn(),
  updateChild: vi.fn(),
  getMyChildHealthPending: vi.fn(),
  setChildHealthConsent: vi.fn(),
}))

vi.mock('@/lib/auth-context', () => ({
  useAuth: () => ({ user: { id: 'p1', name: 'Ana Popescu', phone: '+40712345678' } }),
}))

vi.mock('sonner', () => ({ toast: { error: vi.fn(), success: vi.fn() } }))

const ID = 'ce7a424e-85d8-40cf-9565-983eb2929cb5'

const copil = (consentAt: string | null, allergies: string | null = null) => ({
  id: ID,
  name: 'Andrei Popescu',
  birth_date: '2016-03-12',
  level: null,
  allergies,
  emergency_contact_name: 'Ion Popescu',
  emergency_phone: '0722123456',
  secondary_contact_name: null,
  secondary_phone: null,
  tshirt_size: null,
  photo_consent: true,
  pickup_persons: null,
  swim_level: null,
  medical_notes: null,
  dietary_restrictions: null,
  health_consent_at: consentAt,
  health_consent_version: consentAt ? '1.0' : null,
})

function renderForm(ruta = `/account/child/${ID}`) {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  const router = createMemoryRouter(
    [
      { path: '/account', element: <p>Panoul părintelui</p> },
      { path: '/account/children', element: <p>Lista de copii</p> },
      { path: '/account/child/new', element: <ChildFormPage /> },
      { path: '/account/child/:id', element: <ChildFormPage /> },
    ],
    { initialEntries: [ruta] },
  )
  return render(
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  )
}

beforeEach(() => {
  vi.clearAllMocks()
  vi.mocked(getMyChildHealthPending).mockResolvedValue([])
  vi.mocked(setChildHealthConsent).mockResolvedValue('2026-12-16T10:00:00Z')
  vi.mocked(createChild).mockResolvedValue(copil(null) as never)
  vi.mocked(updateChild).mockResolvedValue(copil(null) as never)
})

const bifa = () => screen.getByRole('checkbox', { name: /Sunt de acord ca datele de sănătate/ })

async function completeazaCopilNou(user: ReturnType<typeof userEvent.setup>) {
  await user.type(await screen.findByLabelText(/^Nume/), 'Andrei Popescu')
  await user.type(screen.getByLabelText(/Data nașterii/), '2016-03-12')
  await user.type(screen.getByLabelText(/Contact urgență/), 'Ion Popescu')
  await user.type(screen.getByLabelText(/Telefon urgență/), '0722123456')
  await user.click(screen.getByLabelText('Da, poate apărea'))
}

test('fără bifă, câmpurile de sănătate sunt închise, iar înotul rămâne liber', async () => {
  renderForm('/account/child/new')
  expect(await screen.findByText(/Bifează acordul ca să completezi/)).toBeInTheDocument()
  expect(bifa()).not.toBeChecked()
  expect(screen.getByLabelText('Alergii / observații')).toBeDisabled()
  expect(screen.getByLabelText('Afecțiuni și medicație')).toBeDisabled()
  expect(screen.getByLabelText('Restricții alimentare')).toBeDisabled()
  expect(screen.getByLabelText('Știe să înoate?')).toBeEnabled()
  expect(screen.getByRole('link', { name: 'Detalii' })).toHaveAttribute(
    'href',
    '/confidentialitate#datele-copiilor',
  )
})

test('un copil nou fără acord se salvează fără date de sănătate și fără acord', async () => {
  const user = userEvent.setup()
  renderForm('/account/child/new')
  await completeazaCopilNou(user)
  await user.click(screen.getByRole('button', { name: 'Salvează' }))
  await waitFor(() => expect(createChild).toHaveBeenCalledTimes(1))
  expect(vi.mocked(createChild).mock.calls[0][0]).not.toHaveProperty('allergies')
  expect(setChildHealthConsent).not.toHaveBeenCalled()
  expect(updateChild).not.toHaveBeenCalled()
})

test('un copil nou cu acord: întâi copilul, apoi acordul, apoi datele de sănătate', async () => {
  const user = userEvent.setup()
  renderForm('/account/child/new')
  await completeazaCopilNou(user)
  await user.click(bifa())
  await user.type(screen.getByLabelText('Alergii / observații'), ' Arahide ')
  await user.click(screen.getByRole('button', { name: 'Salvează' }))
  await waitFor(() => expect(updateChild).toHaveBeenCalledTimes(1))
  expect(vi.mocked(createChild).mock.calls[0][0]).not.toHaveProperty('allergies')
  expect(setChildHealthConsent).toHaveBeenCalledWith(ID, true)
  expect(updateChild).toHaveBeenCalledWith(ID, {
    allergies: 'Arahide',
    medical_notes: null,
    dietary_restrictions: null,
  })
  const [creat] = vi.mocked(createChild).mock.invocationCallOrder
  const [acord] = vi.mocked(setChildHealthConsent).mock.invocationCallOrder
  const [date] = vi.mocked(updateChild).mock.invocationCallOrder
  expect(creat).toBeLessThan(acord)
  expect(acord).toBeLessThan(date)
})

test('la editare, acordul nou se cere înaintea salvării datelor', async () => {
  const user = userEvent.setup()
  vi.mocked(getChild).mockResolvedValue(copil(null) as never)
  renderForm()
  await screen.findByDisplayValue('Andrei Popescu')
  await user.click(bifa())
  await user.type(screen.getByLabelText('Restricții alimentare'), 'Fără lactoză')
  await user.click(screen.getByRole('button', { name: 'Salvează' }))
  await waitFor(() => expect(updateChild).toHaveBeenCalledTimes(1))
  expect(setChildHealthConsent).toHaveBeenCalledWith(ID, true)
  expect(vi.mocked(setChildHealthConsent).mock.invocationCallOrder[0]).toBeLessThan(
    vi.mocked(updateChild).mock.invocationCallOrder[0],
  )
  expect(updateChild).toHaveBeenCalledWith(
    ID,
    expect.objectContaining({ dietary_restrictions: 'Fără lactoză' }),
  )
})

test('cu acordul dat se vede data, iar retragerea cere confirmare și șterge datele', async () => {
  const user = userEvent.setup()
  vi.mocked(getChild).mockResolvedValue(copil('2026-12-15T23:30:00Z', 'Arahide') as never)
  renderForm()
  expect(await screen.findByText('Acord dat pe 16.12.2026.')).toBeInTheDocument()
  expect(bifa()).toBeChecked()
  expect(screen.getByLabelText('Alergii / observații')).toHaveValue('Arahide')
  vi.mocked(getChild).mockResolvedValue(copil(null) as never)
  await user.click(screen.getByRole('button', { name: 'Retrage acordul' }))
  const dialog = await screen.findByRole('alertdialog', {
    name: 'Retragi acordul pentru datele de sănătate?',
  })
  expect(
    within(dialog).getByText(
      'Datele de sănătate ale copilului se șterg acum și antrenorii nu le mai văd. Continui?',
    ),
  ).toBeInTheDocument()
  await user.click(within(dialog).getByRole('button', { name: 'Retrage și șterge' }))
  await waitFor(() => expect(setChildHealthConsent).toHaveBeenCalledWith(ID, false))
  await waitFor(() => expect(screen.getByLabelText('Alergii / observații')).toHaveValue(''))
  expect(bifa()).not.toBeChecked()
  expect(screen.getByLabelText('Alergii / observații')).toBeDisabled()
})

test('datele vechi fără acord: formularul cere alegerea și nu le suprascrie la salvare', async () => {
  const user = userEvent.setup()
  vi.mocked(getChild).mockResolvedValue(copil(null) as never)
  vi.mocked(getMyChildHealthPending).mockResolvedValue([{ child_id: ID }] as never)
  renderForm()
  expect(
    await screen.findByText(/Avem salvate date de sănătate pentru Andrei Popescu/),
  ).toBeInTheDocument()
  await user.click(screen.getByRole('button', { name: 'Salvează' }))
  await waitFor(() => expect(updateChild).toHaveBeenCalledTimes(1))
  expect(vi.mocked(updateChild).mock.calls[0][1]).not.toHaveProperty('allergies')
  expect(setChildHealthConsent).not.toHaveBeenCalled()
})

test('copil nou: dacă acordul pică după creare, reîncercarea nu mai creează alt copil', async () => {
  const user = userEvent.setup()
  vi.mocked(setChildHealthConsent).mockRejectedValueOnce(new Error('offline'))
  renderForm('/account/child/new')
  await completeazaCopilNou(user)
  await user.click(bifa())
  await user.type(screen.getByLabelText('Alergii / observații'), 'Arahide')
  await user.click(screen.getByRole('button', { name: 'Salvează' }))
  await waitFor(() =>
    expect(toast.error).toHaveBeenCalledWith(
      'Copilul a fost adăugat, dar datele de sănătate nu s-au salvat. Încearcă din nou.',
    ),
  )
  await user.click(screen.getByRole('button', { name: 'Salvează' }))
  await waitFor(() => expect(screen.getByText('Lista de copii')).toBeInTheDocument())
  expect(createChild).toHaveBeenCalledTimes(1)
  expect(setChildHealthConsent).toHaveBeenCalledTimes(2)
  expect(updateChild).toHaveBeenCalledWith(
    ID,
    expect.objectContaining({ name: 'Andrei Popescu', allergies: 'Arahide' }),
  )
})

test('la editare, acord salvat dar date nesalvate: mesajul spune ce s-a salvat', async () => {
  const user = userEvent.setup()
  vi.mocked(getChild).mockResolvedValue(copil(null) as never)
  vi.mocked(updateChild).mockRejectedValueOnce(new Error('offline'))
  renderForm()
  await screen.findByDisplayValue('Andrei Popescu')
  await user.click(bifa())
  await user.click(screen.getByRole('button', { name: 'Salvează' }))
  await waitFor(() =>
    expect(toast.error).toHaveBeenCalledWith(
      'Acordul a fost salvat, dar celelalte date nu. Încearcă din nou.',
    ),
  )
})

test('retragerea acordului nu pierde modificările nesalvate din alte câmpuri', async () => {
  const user = userEvent.setup()
  vi.mocked(getChild).mockResolvedValue(copil('2026-12-15T23:30:00Z', 'Arahide') as never)
  renderForm()
  const nume = await screen.findByDisplayValue('Andrei Popescu')
  await user.clear(nume)
  await user.type(nume, 'Andrei Ionescu')
  vi.mocked(getChild).mockResolvedValue(copil(null) as never)
  await user.click(screen.getByRole('button', { name: 'Retrage acordul' }))
  const dialog = await screen.findByRole('alertdialog')
  await user.click(within(dialog).getByRole('button', { name: 'Retrage și șterge' }))
  await waitFor(() => expect(bifa()).not.toBeChecked())
  await waitFor(() => expect(screen.getByLabelText('Alergii / observații')).toHaveValue(''))
  expect(screen.getByLabelText(/^Nume/)).toHaveValue('Andrei Ionescu')
})

test('dacă nu știm încă de datele vechi, secțiunea rămâne blocată și nu trimite sănătatea', async () => {
  const user = userEvent.setup()
  vi.mocked(getChild).mockResolvedValue(copil(null) as never)
  vi.mocked(getMyChildHealthPending).mockRejectedValue(new Error('offline'))
  renderForm()
  await screen.findByDisplayValue('Andrei Popescu')
  expect(await screen.findByText('Nu am putut verifica datele de sănătate.')).toBeInTheDocument()
  expect(screen.queryByRole('checkbox', { name: /Sunt de acord/ })).not.toBeInTheDocument()
  expect(screen.getByLabelText('Alergii / observații')).toBeDisabled()
  await user.click(screen.getByRole('button', { name: 'Salvează' }))
  await waitFor(() => expect(updateChild).toHaveBeenCalledTimes(1))
  expect(vi.mocked(updateChild).mock.calls[0][1]).not.toHaveProperty('allergies')
  expect(setChildHealthConsent).not.toHaveBeenCalled()
})

test('lista copiilor: „Dau acordul” cere bifa, apoi mută datele înapoi', async () => {
  const user = userEvent.setup()
  vi.mocked(getMyChildren).mockResolvedValue([copil(null)] as never)
  vi.mocked(getMyEnrollments).mockResolvedValue([])
  vi.mocked(getMyChildHealthPending).mockResolvedValue([{ child_id: ID }] as never)
  render(
    <QueryClientProvider
      client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
    >
      <MemoryRouter>
        <ChildrenPage />
      </MemoryRouter>
    </QueryClientProvider>,
  )
  await screen.findByText(/Avem salvate date de sănătate pentru Andrei Popescu/)
  await user.click(screen.getByRole('button', { name: 'Dau acordul' }))
  const dialog = await screen.findByRole('alertdialog', { name: 'Acord pentru datele de sănătate' })
  const confirma = within(dialog).getByRole('button', { name: 'Dau acordul' })
  expect(confirma).toBeDisabled()
  await user.click(within(dialog).getByRole('checkbox', { name: /Sunt de acord/ }))
  await user.click(confirma)
  await waitFor(() => expect(setChildHealthConsent).toHaveBeenCalledWith(ID, true))
})

test('lista copiilor: „Șterge datele” cere confirmare și retrage acordul', async () => {
  const user = userEvent.setup()
  vi.mocked(getMyChildren).mockResolvedValue([copil(null)] as never)
  vi.mocked(getMyEnrollments).mockResolvedValue([])
  vi.mocked(getMyChildHealthPending).mockResolvedValue([{ child_id: ID }] as never)
  render(
    <QueryClientProvider
      client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
    >
      <MemoryRouter>
        <ChildrenPage />
      </MemoryRouter>
    </QueryClientProvider>,
  )
  await user.click(await screen.findByRole('button', { name: 'Șterge datele' }))
  const dialog = await screen.findByRole('alertdialog', {
    name: 'Ștergi datele de sănătate salvate pentru Andrei Popescu?',
  })
  await user.click(within(dialog).getByRole('button', { name: 'Șterge datele' }))
  await waitFor(() => expect(setChildHealthConsent).toHaveBeenCalledWith(ID, false))
})

const participant = (date: Partial<CopilInscris>): CopilInscris => ({
  enrollmentId: 'e1',
  stare: 'ACTIVE',
  inscrisLa: '2026-12-01T10:00:00Z',
  fel: 'child',
  copilId: 'c1',
  nume: 'Maria Ionescu',
  dataNasterii: '2016-05-01',
  marimeTricou: null,
  alergii: null,
  contactUrgenta: null,
  telefonUrgenta: null,
  contactSecundar: null,
  telefonSecundar: null,
  acordFoto: true,
  cineRidica: null,
  inot: null,
  afectiuni: null,
  restrictiiAlimentare: null,
  ...date,
})

function renderParticipanti(items: CopilInscris[]) {
  render(
    <MemoryRouter>
      <ParticipantRows
        groups={[{ key: 'g', title: 'Grupa', items }]}
        ziuaTaberei="2027-07-01"
        baza="/coach/camps"
        sosire={() => null}
      />
    </MemoryRouter>,
  )
}

test('organizatorul vede un text neutru când nu există date de sănătate', () => {
  renderParticipanti([participant({})])
  expect(
    screen.getByText('Părintele nu a adăugat date de sănătate în aplicație.'),
  ).toBeInTheDocument()
})

test('organizatorul nu vede textul neutru când există date de sănătate', () => {
  renderParticipanti([participant({ alergii: 'Arahide' })])
  expect(
    screen.queryByText('Părintele nu a adăugat date de sănătate în aplicație.'),
  ).not.toBeInTheDocument()
})

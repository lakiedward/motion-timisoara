import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { vi } from 'vitest'

import AdminClubsPage from './AdminClubsPage'
import {
  approveClub,
  getAllClubs,
  rejectClub,
  withdrawClubApproval,
  getAllCourses,
  type AdminClub,
  type AdminCourse,
} from '@/api/admin'

vi.mock('@/api/admin', () => ({
  approveClub: vi.fn(),
  getAllClubs: vi.fn(),
  rejectClub: vi.fn(),
  withdrawClubApproval: vi.fn(),
  getAllCourses: vi.fn(),
}))

const mockedClubs = vi.mocked(getAllClubs)
const mockedCourses = vi.mocked(getAllCourses)

const curs = (club_id: string, active: boolean) => ({ club_id, active }) as AdminCourse

function renderPage(ruta = '/admin/clubs') {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={[ruta]}>
        <Routes>
          <Route path="/admin/clubs" element={<AdminClubsPage />} />
          <Route path="/admin/codes" element={<div>pagina coduri invitație</div>} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  )
}

function club(over: Partial<AdminClub> & { id: string; name: string }): AdminClub {
  return {
    city: 'Timișoara',
    email: `${over.id}@club.test`,
    phone: null,
    company_cui: null,
    company_name: null,
    company_address: null,
    company_reg_number: null,
    approved_at: '2026-09-01T00:00:00Z',
    rejected_at: null,
    rejection_kind: null,
    rejection_reason: null,
    rejected_by_name: null,
    ...over,
  }
}

const listaNesortata = (): AdminClub[] => [
  club({ id: 'z', name: 'Zebra Club', city: 'Arad', email: 'zebra@club.test' }),
  club({ id: 'a', name: 'Alpha Club', city: null, email: 'alpha@club.test' }),
  club({ id: 'm', name: 'Club Mișcare', city: 'Timișoara', email: null }),
  club({ id: 'g', name: 'Gamma Club', city: '', email: '   ' }),
  club({ id: 'b', name: 'Beta Club', city: 'Cluj', email: 'beta@club.test' }),
  club({ id: 'd', name: 'Delta Club', city: 'Oradea', email: 'delta@club.test' }),
]

function asteaptaLista() {
  return screen.findByText('Alpha Club')
}

function carduri() {
  return screen.getAllByRole('list').flatMap((l) => within(l).getAllByRole('listitem'))
}

function numeClub(nume: string) {
  return screen.getByText(
    (_, el) => el?.textContent === nume && el.classList.contains('font-semibold'),
  )
}

function grup(nume: string) {
  return screen.getByRole('region', { name: nume })
}

beforeEach(() => {
  vi.clearAllMocks()
  mockedCourses.mockResolvedValue([curs('a', true), curs('a', false), curs('z', false)])
})

test('un singur H1 Cluburi, fără subtitlu și fără trunchiere', async () => {
  mockedClubs.mockResolvedValue(listaNesortata())
  renderPage()
  const titlu = await screen.findByRole('heading', { level: 1, name: 'Cluburi' })
  expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1)
  expect(titlu.className).toMatch(/break-words/)
  expect(titlu.className).not.toMatch(/truncate/)
})

test('cluburile sunt grupate după activitate, primul grup deschis, fără overflow', async () => {
  mockedClubs.mockResolvedValue(listaNesortata())
  renderPage()
  await asteaptaLista()
  const butoane = screen.getAllByRole('button', { expanded: true })
  expect(butoane).toHaveLength(1)
  expect(butoane[0]).toHaveTextContent('Cu cursuri active')
  expect(screen.getByRole('button', { name: /Doar cursuri inactive/ })).toHaveAttribute(
    'aria-expanded',
    'false',
  )
  expect(screen.getByRole('button', { name: /Fără cursuri/ })).toHaveAttribute(
    'aria-expanded',
    'false',
  )
  expect(within(grup('Cu cursuri active')).getByText('Alpha Club')).toBeInTheDocument()
  expect(screen.getByText('6 cluburi, 1 cu cursuri active')).toBeInTheDocument()
  for (const l of screen.getAllByRole('list')) expect(l.className).not.toMatch(/overflow-x-auto/)
})

test('un grup mare arată 4 cluburi și Vezi toate', async () => {
  mockedCourses.mockResolvedValue([])
  mockedClubs.mockResolvedValue(listaNesortata())
  renderPage()
  await asteaptaLista()
  expect(carduri()).toHaveLength(4)
  await userEvent.click(screen.getByRole('button', { name: 'Vezi toate cele 6 cluburi' }))
  expect(carduri()).toHaveLength(6)
})

test('cardul arată nume, oraș, email și cursurile, cu — unde lipsește', async () => {
  mockedCourses.mockResolvedValue([curs('a', true), curs('a', false)])
  mockedClubs.mockResolvedValue(listaNesortata())
  renderPage()
  await asteaptaLista()
  await userEvent.click(screen.getByRole('button', { name: /Fără cursuri/ }))
  await userEvent.click(screen.getByRole('button', { name: /Vezi toate/ }))

  const alpha = carduri().find((item) => within(item).queryByText('Alpha Club'))!
  expect(within(alpha).getAllByText('—')).toHaveLength(1)
  expect(within(alpha).getByText('alpha@club.test')).toBeInTheDocument()
  expect(alpha).toHaveTextContent('1 activ din 2 cursuri')

  const miscare = carduri().find((item) => within(item).queryByText('Club Mișcare'))!
  expect(within(miscare).getByText('Timișoara')).toBeInTheDocument()
  expect(within(miscare).getByText('—')).toBeInTheDocument()
  expect(miscare).toHaveTextContent('Niciun curs')

  const gamma = carduri().find((item) => within(item).queryByText('Gamma Club'))!
  expect(within(gamma).getAllByText('—')).toHaveLength(2)
})

test('fiecare rând de club are un singur link, „Editează”, spre formularul de editare', async () => {
  mockedClubs.mockResolvedValue(listaNesortata())
  renderPage()
  await asteaptaLista()
  expect(screen.getByRole('link', { name: 'Editează Alpha Club' })).toHaveAttribute(
    'href',
    expect.stringMatching(/^\/admin\/clubs\/[^/]+\/edit$/),
  )
  for (const card of carduri()) {
    expect(card.tagName).toBe('LI')
    const links = within(card).getAllByRole('link')
    expect(links).toHaveLength(1)
    expect(links[0]).toHaveTextContent('Editează')
  }
})

test('cautarea filtreaza dupa nume, oras sau email, peste diacritice, si deschide grupurile', async () => {
  mockedClubs.mockResolvedValue(listaNesortata())
  renderPage()
  await asteaptaLista()
  const camp = screen.getByLabelText(/Caută cluburi/)

  await userEvent.type(camp, 'miscare')
  await waitFor(() => expect(numeClub('Club Mișcare')).toBeInTheDocument())
  expect(screen.queryByText('Alpha Club')).not.toBeInTheDocument()

  await userEvent.clear(camp)
  await userEvent.type(camp, 'oradea')
  await waitFor(() => expect(screen.getByText('Delta Club')).toBeInTheDocument())
  expect(screen.queryByText('Zebra Club')).not.toBeInTheDocument()
  expect(screen.getByText('1 din 6 cluburi')).toBeInTheDocument()

  await userEvent.clear(camp)
  await userEvent.type(camp, 'zebra@')
  await waitFor(() => expect(numeClub('Zebra Club')).toBeInTheDocument())
  expect(screen.queryByText('Alpha Club')).not.toBeInTheDocument()
})

test('cautarea dupa CUI, cu sau fara RO, gaseste clubul si in De aprobat', async () => {
  mockedClubs.mockResolvedValue([
    ...listaNesortata(),
    club({ id: 'n', name: 'Club Nou', approved_at: null, company_cui: '49252540', company_name: 'ACVATIC SPORT S.R.L.' }),
  ])
  renderPage()
  await asteaptaLista()
  const camp = screen.getByLabelText(/Caută cluburi după nume, oraș, email, CUI/)
  expect(camp).toHaveAttribute('placeholder', 'Caută nume, oraș, email sau CUI')

  await userEvent.type(camp, 'RO-49252540')
  const deAprobat = await screen.findByRole('region', { name: 'De aprobat' })
  await waitFor(() => expect(within(deAprobat).getByText('Club Nou')).toBeInTheDocument())
  expect(screen.queryByText('Alpha Club')).not.toBeInTheDocument()

  await userEvent.clear(camp)
  await userEvent.type(camp, 'acvatic')
  await waitFor(() =>
    expect(within(screen.getByRole('region', { name: 'De aprobat' })).getByText('Club Nou')).toBeInTheDocument(),
  )
  expect(screen.queryByText('Alpha Club')).not.toBeInTheDocument()
})

test('cautarea dupa proprietar gaseste clubul si arata randul Proprietar doar la potrivire', async () => {
  mockedClubs.mockResolvedValue(
    listaNesortata().map((c) =>
      c.id === 'z'
        ? { ...c, owner_user_id: 'u-z', owner_name: 'Ion Popescu', owner_email: 'ion.popescu@mail.ro', owner_role: 'COACH' }
        : c,
    ),
  )
  renderPage()
  await asteaptaLista()
  const camp = screen.getByLabelText('Caută cluburi după nume, oraș, email, CUI, firmă sau proprietar')
  expect(screen.queryByText(/Proprietar:/)).not.toBeInTheDocument()

  await userEvent.type(camp, 'popescu')
  await waitFor(() => expect(numeClub('Zebra Club')).toBeInTheDocument())
  expect(screen.queryByText('Alpha Club')).not.toBeInTheDocument()
  expect(screen.getByText(/Proprietar:/)).toHaveTextContent(/^Proprietar: Ion Popescu$/)

  await userEvent.clear(camp)
  await userEvent.type(camp, '@mail.ro')
  await waitFor(() =>
    expect(screen.getByText(/Proprietar:/)).toHaveTextContent(/^Proprietar: ion\.popescu@mail\.ro$/),
  )

  await userEvent.clear(camp)
  await userEvent.type(camp, 'zebra')
  await waitFor(() => expect(numeClub('Zebra Club')).toBeInTheDocument())
  expect(screen.queryByText(/Proprietar:/)).not.toBeInTheDocument()
})

test('filtrul Oraș păstrează doar cluburile din orașul ales', async () => {
  mockedClubs.mockResolvedValue(listaNesortata())
  renderPage()
  await asteaptaLista()
  const oras = within(screen.getByRole('group', { name: 'Oraș' }))
  await userEvent.click(oras.getByRole('button', { name: /Arad/ }))
  expect(await screen.findByText('Zebra Club')).toBeInTheDocument()
  expect(screen.queryByText('Alpha Club')).not.toBeInTheDocument()
  expect(screen.getByText('1 din 6 cluburi')).toBeInTheDocument()
})

test('lista goala are mesajul ei si nu ofera reincercare sau stergerea filtrelor', async () => {
  mockedClubs.mockResolvedValue([])
  renderPage()
  expect(await screen.findByText('Niciun club înregistrat.')).toBeInTheDocument()
  expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  expect(screen.queryByRole('button', { name: 'Reîncearcă' })).not.toBeInTheDocument()
  expect(screen.queryByText('Niciun club găsit.')).not.toBeInTheDocument()
  expect(screen.queryByRole('button', { name: 'Șterge filtrele' })).not.toBeInTheDocument()
})

test('o cautare fara rezultate spune Niciun club găsit, nu ca baza e goala', async () => {
  mockedClubs.mockResolvedValue(listaNesortata())
  renderPage()
  await asteaptaLista()
  const camp = screen.getByLabelText(/Caută cluburi/)
  await userEvent.type(camp, 'zzz')
  expect(await screen.findByText('Niciun club găsit.')).toBeInTheDocument()
  expect(screen.queryByText('Niciun club înregistrat.')).not.toBeInTheDocument()

  await userEvent.click(screen.getByRole('button', { name: 'Șterge filtrele' }))
  expect(await screen.findByText('Alpha Club')).toBeInTheDocument()
  expect(camp).toHaveValue('')
  expect(screen.queryByText('Niciun club găsit.')).not.toBeInTheDocument()
})

test('o incarcare esuata da mesaj propriu si reincercare, nu ecranul de lista goala', async () => {
  mockedClubs.mockRejectedValue(new Error('500'))
  renderPage()
  const alerta = await screen.findByRole('alert')
  expect(within(alerta).getByText('Nu am putut încărca cluburile.')).toBeInTheDocument()
  expect(within(alerta).getByRole('button', { name: 'Reîncearcă' })).toBeInTheDocument()
  expect(screen.queryByText('Niciun club înregistrat.')).not.toBeInTheDocument()
})

test('Reîncearcă e dezactivat cu Se reîncearcă…, apoi mută focusul pe H1', async () => {
  let resolveRetry: ((value: AdminClub[]) => void) | undefined
  mockedClubs.mockRejectedValueOnce(new Error('500')).mockImplementationOnce(
    () =>
      new Promise((resolve) => {
        resolveRetry = resolve
      }),
  )
  renderPage()
  await userEvent.click(await screen.findByRole('button', { name: 'Reîncearcă' }))
  const busy = await screen.findByRole('button', { name: 'Se reîncearcă…' })
  expect(busy).toBeDisabled()
  resolveRetry!(listaNesortata())
  expect(await screen.findByText('Alpha Club')).toBeInTheDocument()
  expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  await waitFor(() => {
    expect(document.activeElement).toBe(screen.getByRole('heading', { level: 1, name: /^Cluburi/ }))
  })
})

test('fără cursuri încărcate, lista rămâne utilizabilă într-un singur grup', async () => {
  mockedCourses.mockRejectedValue(new Error('500'))
  mockedClubs.mockResolvedValue(listaNesortata())
  renderPage()
  expect(await screen.findByRole('button', { name: /Toate cluburile/ })).toHaveAttribute(
    'aria-expanded',
    'true',
  )
  expect(screen.queryByText(/active din/)).not.toBeInTheDocument()
  expect(screen.getByText('6 cluburi')).toBeInTheDocument()
})

test('în fiecare grup cluburile sunt sortate A-Z după nume', async () => {
  mockedCourses.mockResolvedValue([])
  mockedClubs.mockResolvedValue(listaNesortata())
  renderPage()
  await asteaptaLista()
  await userEvent.click(screen.getByRole('button', { name: /Vezi toate/ }))
  const nume = carduri().map((item) => item.querySelector('.font-semibold')?.textContent)
  expect(nume).toEqual([
    'Alpha Club',
    'Beta Club',
    'Club Mișcare',
    'Delta Club',
    'Gamma Club',
    'Zebra Club',
  ])
})

test('Club nou duce la /admin/codes', async () => {
  mockedClubs.mockResolvedValue(listaNesortata())
  renderPage()
  const adauga = await screen.findByRole('link', { name: 'Club nou' })
  expect(adauga).toHaveAttribute('href', '/admin/codes')
  await userEvent.click(adauga)
  expect(screen.getByText('pagina coduri invitație')).toBeInTheDocument()
})

test('in incarcare, antetul ramane si apare scheletul', async () => {
  mockedClubs.mockReturnValue(new Promise(() => {}) as never)
  renderPage()
  expect(screen.getByRole('heading', { level: 1, name: /^Cluburi/ })).toBeInTheDocument()
  expect(screen.getByRole('link', { name: 'Club nou' })).toBeInTheDocument()
  expect(document.querySelector('[aria-busy="true"]')).toBeInTheDocument()
  expect(document.querySelectorAll('[data-slot="skeleton"]').length).toBeGreaterThan(2)
})

test('cluburile în așteptare apar în cardul De aprobat, nu în grupuri', async () => {
  mockedClubs.mockResolvedValue([
    ...listaNesortata(),
    club({ id: 'n', name: 'Club Nou', email: 'nou@club.test', approved_at: null }),
  ])
  renderPage()
  await asteaptaLista()
  const deAprobat = screen.getByRole('region', { name: 'De aprobat' })
  expect(within(deAprobat).getByText('Club Nou')).toBeInTheDocument()
  expect(deAprobat).toHaveTextContent('1 club nou, ascuns de pe site până îl aprobi')
  expect(within(grup('Fără cursuri')).queryByText('Club Nou')).not.toBeInTheDocument()
})

test('De aprobat arată firma verificată la ANAF și telefonul', async () => {
  mockedClubs.mockResolvedValue([
    ...listaNesortata(),
    club({
      id: 'n',
      name: 'Club Nou',
      approved_at: null,
      phone: '0712345678',
      company_cui: '49252540',
      company_name: 'CLUB NOU S.R.L.',
      company_address: 'JUD. TIMIȘ, TIMIȘOARA',
      company_reg_number: 'J2023004752357',
    }),
    club({ id: 'm', name: 'Club Fără Răspuns', approved_at: null, company_cui: '12345674' }),
  ])
  renderPage()
  await asteaptaLista()
  const deAprobat = screen.getByRole('region', { name: 'De aprobat' })
  expect(within(deAprobat).getByText('Verificat la ANAF')).toBeInTheDocument()
  expect(within(deAprobat).getByText('CLUB NOU S.R.L.')).toBeInTheDocument()
  expect(within(deAprobat).getByText('CUI 49252540 · J2023004752357')).toBeInTheDocument()
  expect(within(deAprobat).getByText('JUD. TIMIȘ, TIMIȘOARA')).toBeInTheDocument()
  expect(within(deAprobat).getByRole('link', { name: '0712345678' })).toHaveAttribute(
    'href',
    'tel:0712345678',
  )
  expect(within(deAprobat).getByText('Neverificat la ANAF')).toBeInTheDocument()
  expect(deAprobat).toHaveTextContent('CUI 12345674. ANAF nu a răspuns la înscriere')
})

test('un club retrimis de proprietar arată în De aprobat respingerea anterioară și motivul', async () => {
  mockedClubs.mockResolvedValue([
    ...listaNesortata(),
    club({
      id: 'r',
      name: 'Club Retrimis',
      approved_at: null,
      previous_rejection_kind: 'REJECTED',
      previous_rejection_reason: 'Lipsește certificatul de înregistrare',
      previous_rejected_at: '2026-12-12T10:00:00Z',
      previous_rejected_by_name: 'Admin Unu',
      resubmitted_at: '2026-12-16T09:00:00Z',
      resubmit_count: 1,
    }),
    club({
      id: 'w',
      name: 'Club De Trei Ori',
      approved_at: null,
      previous_rejection_kind: 'WITHDRAWN',
      previous_rejection_reason: 'Firma a fost radiată',
      previous_rejected_at: '2026-12-10T10:00:00Z',
      previous_rejected_by_name: null,
      resubmitted_at: '2026-12-15T09:00:00Z',
      resubmit_count: 3,
    }),
    club({ id: 'n', name: 'Club Nou', approved_at: null }),
  ])
  renderPage()
  await asteaptaLista()
  const deAprobat = screen.getByRole('region', { name: 'De aprobat' })
  const retrimis = within(deAprobat).getByText('Club Retrimis').closest('li')!
  expect(within(retrimis).getByText('Retrimis la verificare')).toBeInTheDocument()
  expect(retrimis).toHaveTextContent('16 dec. 2026')
  expect(retrimis).toHaveTextContent('Respins anterior: 12 dec. 2026, de Admin Unu')
  expect(within(retrimis).getByText('Lipsește certificatul de înregistrare')).toBeInTheDocument()
  const deTreiOri = within(deAprobat).getByText('Club De Trei Ori').closest('li')!
  expect(within(deTreiOri).getByText('Retrimis de 3 ori')).toBeInTheDocument()
  expect(deTreiOri).toHaveTextContent('Aprobare retrasă anterior: 10 dec. 2026')
  expect(deTreiOri).not.toHaveTextContent(', de ')
  expect(within(deTreiOri).getByText('Firma a fost radiată')).toBeInTheDocument()
  const nou = within(deAprobat).getByText('Club Nou').closest('li')!
  expect(nou).not.toHaveTextContent('anterior')
  expect(within(nou).queryByText(/Retrimis/)).not.toBeInTheDocument()
})

test('fără cluburi în așteptare nu apare cardul De aprobat', async () => {
  mockedClubs.mockResolvedValue(listaNesortata())
  renderPage()
  await asteaptaLista()
  expect(screen.queryByRole('region', { name: 'De aprobat' })).not.toBeInTheDocument()
})

test('Aprobă cere confirmare, apoi aprobă clubul și reîncarcă lista', async () => {
  const user = userEvent.setup()
  vi.mocked(approveClub).mockResolvedValue(undefined)
  mockedClubs.mockResolvedValue([
    ...listaNesortata(),
    club({ id: 'n', name: 'Club Nou', approved_at: null }),
  ])
  const invalidate = vi.spyOn(QueryClient.prototype, 'invalidateQueries')
  renderPage()
  await asteaptaLista()
  await user.click(screen.getByRole('button', { name: 'Aprobă Club Nou' }))
  const dialog = await screen.findByRole('alertdialog', { name: 'Aprobi clubul Club Nou?' })
  expect(approveClub).not.toHaveBeenCalled()
  await user.click(within(dialog).getByRole('button', { name: 'Aprobă clubul' }))
  await waitFor(() => expect(approveClub).toHaveBeenCalledWith('n'))
  await waitFor(() => expect(mockedClubs).toHaveBeenCalledTimes(2))
  expect(invalidate).toHaveBeenCalledWith({ queryKey: ['admin-stats'] })
  invalidate.mockRestore()
})

test('Respinge cere un motiv de cel puțin 10 caractere, apoi respinge clubul', async () => {
  const user = userEvent.setup()
  vi.mocked(rejectClub).mockResolvedValue(undefined)
  mockedClubs.mockResolvedValue([
    ...listaNesortata(),
    club({ id: 'n', name: 'Club Nou', approved_at: null }),
  ])
  renderPage()
  await asteaptaLista()
  const invalidate = vi.spyOn(QueryClient.prototype, 'invalidateQueries')
  await user.click(screen.getByRole('button', { name: 'Respinge Club Nou' }))
  const dialog = await screen.findByRole('alertdialog', { name: 'Respingi clubul Club Nou?' })
  const confirma = within(dialog).getByRole('button', { name: 'Respinge clubul' })
  const motiv = within(dialog).getByLabelText('Motivul (îl va vedea proprietarul)')
  await user.type(motiv, 'scurt')
  expect(confirma).toBeDisabled()
  expect(dialog).toHaveTextContent('Cel puțin 10 caractere (5/500).')
  await user.type(motiv, ' dar acum e destul')
  expect(confirma).toBeEnabled()
  await user.click(confirma)
  await waitFor(() =>
    expect(rejectClub).toHaveBeenCalledWith('n', 'scurt dar acum e destul'),
  )
  await waitFor(() => expect(mockedClubs).toHaveBeenCalledTimes(2))
  expect(invalidate).toHaveBeenCalledWith({ queryKey: ['admin-stats'] })
  invalidate.mockRestore()
})

test('cluburile respinse apar separat, cu motivul, și pot fi aprobate', async () => {
  mockedClubs.mockResolvedValue([
    ...listaNesortata(),
    club({ id: 'n', name: 'Club Nou', approved_at: null }),
    club({
      id: 'r',
      name: 'Club Respins',
      approved_at: null,
      rejected_at: '2026-12-10T10:00:00Z',
      rejection_kind: 'REJECTED',
      rejection_reason: 'Datele firmei nu se potrivesc',
      rejected_by_name: 'Ana Admin',
    }),
    club({
      id: 'w',
      name: 'Club Retras',
      approved_at: null,
      rejected_at: '2026-12-11T10:00:00Z',
      rejection_kind: 'WITHDRAWN',
      rejection_reason: 'Reclamații repetate de la părinți',
      rejected_by_name: null,
    }),
  ])
  renderPage()
  await asteaptaLista()
  const deAprobat = screen.getByRole('region', { name: 'De aprobat' })
  expect(within(deAprobat).queryByText('Club Respins')).not.toBeInTheDocument()
  const respinse = screen.getByRole('region', { name: 'Respinse sau cu aprobarea retrasă' })
  expect(within(respinse).getByText('Respins')).toBeInTheDocument()
  expect(within(respinse).getByText('Aprobare retrasă')).toBeInTheDocument()
  expect(respinse).toHaveTextContent('Datele firmei nu se potrivesc')
  expect(respinse).toHaveTextContent('de Ana Admin')
  expect(within(respinse).getByRole('button', { name: 'Aprobă Club Respins' })).toBeInTheDocument()
  expect(within(respinse).queryByRole('button', { name: /^Respinge/ })).not.toBeInTheDocument()
})

test('Retrage aprobarea unui club aprobat cere motiv și spune că ofertele se închid', async () => {
  const user = userEvent.setup()
  vi.mocked(withdrawClubApproval).mockResolvedValue(undefined)
  mockedClubs.mockResolvedValue(listaNesortata())
  renderPage()
  await asteaptaLista()
  await user.click(screen.getByRole('button', { name: 'Retrage aprobarea pentru Alpha Club' }))
  const dialog = await screen.findByRole('alertdialog', {
    name: 'Retragi aprobarea clubului Alpha Club?',
  })
  expect(dialog).toHaveTextContent('Clubul și ofertele lui dispar de pe site')
  await user.type(
    within(dialog).getByLabelText('Motivul (îl va vedea proprietarul)'),
    'Firma a fost radiată',
  )
  await user.click(within(dialog).getByRole('button', { name: 'Retrage aprobarea' }))
  await waitFor(() =>
    expect(withdrawClubApproval).toHaveBeenCalledWith('a', 'Firma a fost radiată'),
  )
  await waitFor(() =>
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument(),
  )
})

test('motivul lung se vede pe două rânduri, iar „Mai mult” îl arată întreg', async () => {
  const user = userEvent.setup()
  const scroll = vi.spyOn(HTMLElement.prototype, 'scrollHeight', 'get').mockReturnValue(120)
  const client = vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(40)
  mockedClubs.mockResolvedValue([
    ...listaNesortata(),
    club({
      id: 'r',
      name: 'Club Respins',
      approved_at: null,
      rejected_at: '2026-12-10T10:00:00Z',
      rejection_kind: 'REJECTED',
      rejection_reason: 'Datele firmei nu se potrivesc cu cele de la ANAF. '.repeat(8).trim(),
      rejected_by_name: 'Ana Admin',
    }),
  ])
  renderPage()
  await asteaptaLista()
  const respinse = screen.getByRole('region', { name: 'Respinse sau cu aprobarea retrasă' })
  const motiv = within(respinse).getByText(/^Datele firmei/)
  expect(motiv).toHaveClass('line-clamp-2')
  await user.click(within(respinse).getByRole('button', { name: 'Mai mult' }))
  expect(motiv).not.toHaveClass('line-clamp-2')
  expect(within(respinse).getByRole('button', { name: 'Mai puțin' })).toHaveAttribute(
    'aria-expanded',
    'true',
  )
  scroll.mockRestore()
  client.mockRestore()
})

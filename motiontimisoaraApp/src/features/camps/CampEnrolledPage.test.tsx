import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { onlineManager, QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'

import { getInscrisiiTaberei, type CopilInscris } from '@/api/camp-enrolled'
import {
  cancelCampEnrollment,
  confirmCampRefund,
  getCampCancellations,
  getCampDeposits,
  type CampCancellation,
} from '@/api/payments/camp-cancellations'
import { getTabaraDeEditat } from '@/api/camps-admin'
import { getCampParticipants, recordCampParticipation } from '@/api/live-location/discovery'
import { toast } from 'sonner'
import CampEnrolledPage from './CampEnrolledPage'

const auth = vi.hoisted(() => ({ role: 'CLUB' as string }))

vi.mock('@/lib/auth-context', () => ({
  useAuth: () => ({ user: { id: 'club-1', role: auth.role } }),
}))

vi.mock('@/api/camp-enrolled', async () => {
  const real = await vi.importActual<typeof import('@/api/camp-enrolled')>('@/api/camp-enrolled')
  return { ...real, getInscrisiiTaberei: vi.fn() }
})

vi.mock('@/api/camps-admin', () => ({
  getTabaraDeEditat: vi.fn(),
}))

vi.mock('@/api/live-location/discovery', () => ({
  getCampParticipants: vi.fn(),
  recordCampParticipation: vi.fn(),
}))

vi.mock('@/api/payments/camp-cancellations', async () => ({
  ...(await vi.importActual<typeof import('@/api/payments/camp-cancellations')>(
    '@/api/payments/camp-cancellations',
  )),
  cancelCampEnrollment: vi.fn(),
  confirmCampRefund: vi.fn(),
  getCampCancellations: vi.fn(),
  getCampDeposits: vi.fn(),
}))

const enrolled = vi.mocked(getInscrisiiTaberei)
const camp = vi.mocked(getTabaraDeEditat)
const participants = vi.mocked(getCampParticipants)
const record = vi.mocked(recordCampParticipation)

function person(
  partial: Partial<CopilInscris> & Pick<CopilInscris, 'enrollmentId' | 'nume' | 'fel'>,
): CopilInscris {
  return {
    stare: 'ACTIVE',
    inscrisLa: '2026-09-22T00:00:00Z',
    copilId: partial.fel === 'adult' ? null : 'child',
    dataNasterii: partial.fel === 'adult' ? null : '2016-01-01',
    marimeTricou: null,
    alergii: null,
    contactUrgenta: null,
    telefonUrgenta: null,
    contactSecundar: null,
    telefonSecundar: null,
    acordFoto: null,
    cineRidica: null,
    inot: null,
    afectiuni: null,
    restrictiiAlimentare: null,
    ...partial,
  }
}

function renderPage(baza: '/club/camps' | '/coach/camps' = '/club/camps') {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[`${baza}/camp-1/enrolled`]}>
        <Routes>
          <Route path={`${baza}/:id/enrolled`} element={<CampEnrolledPage baza={baza} />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  )
}

function waitList() {
  return screen.findByRole('heading', { name: /Participanți\s*\(3 din 3 locuri\)/ })
}

function cardFor(name: string) {
  const card = screen.getByText(name).closest('li')
  if (!card) throw new Error(`Lipsește cardul pentru ${name}`)
  return card
}

beforeEach(() => {
  vi.clearAllMocks()
  auth.role = 'CLUB'
  vi.mocked(getCampDeposits).mockResolvedValue([])
  vi.mocked(getCampCancellations).mockResolvedValue([])
  camp.mockResolvedValue({
    title: 'Tabără audit 152',
    period_start: '2026-10-01',
    period_end: '2026-10-08',
    capacity: 3,
    rules: null,
    rules_file_storage_path: null,
    rules_file_name: null,
    rules_file_content_type: null,
    rules_file_size_bytes: null,
  } as Awaited<ReturnType<typeof getTabaraDeEditat>>)
  enrolled.mockResolvedValue([
    person({ enrollmentId: 'e-spec', nume: 'Copil Spec 520', fel: 'child', copilId: 'c-spec' }),
    person({ enrollmentId: 'e-audit', nume: 'Copil Audit 152', fel: 'child', copilId: 'c-audit' }),
    person({ enrollmentId: 'e-adult', nume: 'Parinte Spec 520', fel: 'adult' }),
  ])
  participants.mockResolvedValue({
    participants: [
      { enrollmentId: 'e-spec', childName: 'Copil Spec 520', arrivedAt: null, departedAt: null },
      { enrollmentId: 'e-audit', childName: 'Copil Audit 152', arrivedAt: null, departedAt: null },
    ],
    startsAt: '2026-10-01T00:00:00Z',
    endsAt: '2026-10-09T00:00:00Z',
    canShare: false,
  })
  record.mockResolvedValue(undefined)
})

test('each person is one row, with arrival on the child and the adult only once', async () => {
  renderPage()
  expect(await waitList()).toBeInTheDocument()
  expect(screen.getAllByText('Copil Spec 520')).toHaveLength(1)
  expect(screen.getAllByText('Copil Audit 152')).toHaveLength(1)
  expect(screen.getAllByText('Parinte Spec 520')).toHaveLength(1)
  expect(screen.queryByRole('heading', { name: 'Prezență în tabără' })).not.toBeInTheDocument()
  expect(screen.queryByText('Prezență în tabără')).not.toBeInTheDocument()

  const adult = cardFor('Parinte Spec 520')
  expect(within(adult).getByText('Adult', { selector: '[data-slot="badge"]' })).toBeInTheDocument()
  expect(within(adult).queryByRole('button', { name: 'Confirmă sosirea' })).not.toBeInTheDocument()
  expect(within(adult).queryByRole('link', { name: /Cod QR/ })).not.toBeInTheDocument()

  const child = cardFor('Copil Spec 520')
  expect(await within(child).findByText('Sosire neconfirmată')).toBeInTheDocument()
  fireEvent.click(within(child).getByRole('button', { name: 'Confirmă sosirea' }))
  await waitFor(() => expect(record).toHaveBeenCalledWith('arrive', 'camp-1', 'e-spec', 'club-1'))
  expect(screen.getAllByText('Copil Spec 520')).toHaveLength(1)
})

test('departure confirmation stays on the same child row', async () => {
  participants.mockResolvedValue({
    participants: [
      {
        enrollmentId: 'e-spec',
        childName: 'Copil Spec 520',
        arrivedAt: '2026-10-01T08:00:00Z',
        departedAt: null,
      },
    ],
    startsAt: '2026-10-01T00:00:00Z',
    endsAt: '2026-10-09T00:00:00Z',
    canShare: false,
  })
  renderPage()
  expect(await screen.findByText('Copil Spec 520')).toBeInTheDocument()
  const child = cardFor('Copil Spec 520')
  expect(await within(child).findByText('Sosire confirmată')).toBeInTheDocument()
  fireEvent.click(within(child).getByRole('button', { name: 'Confirmă plecarea' }))
  expect(within(child).getByText(/a părăsit tabăra/)).toBeInTheDocument()
  expect(cardFor('Copil Audit 152').textContent).not.toContain('a părăsit tabăra')
  fireEvent.click(within(child).getByRole('button', { name: 'Da, a plecat' }))
  await waitFor(() => expect(record).toHaveBeenCalledWith('depart', 'camp-1', 'e-spec', 'club-1'))
})

test('rândul copilului arată sănătatea, mâncarea, acordul foto, înotul și cine îl poate ridica', async () => {
  enrolled.mockResolvedValue([
    person({
      enrollmentId: 'e-spec',
      nume: 'Copil Spec 520',
      fel: 'child',
      copilId: 'c-spec',
      acordFoto: false,
      inot: 'no',
      cineRidica: 'Maria Pop, bunica',
      afectiuni: 'Astm, inhalator în rucsac',
      restrictiiAlimentare: 'Fără lactoză',
    }),
    person({
      enrollmentId: 'e-audit',
      nume: 'Copil Audit 152',
      fel: 'child',
      copilId: 'c-audit',
      acordFoto: true,
      inot: 'yes',
    }),
    person({ enrollmentId: 'e-adult', nume: 'Parinte Spec 520', fel: 'adult' }),
  ])
  renderPage()
  await waitList()

  const deStiut = screen.getByRole('group', { name: 'De știut' })
  expect(within(deStiut).getByRole('button', { name: /Medicație\s*1/ })).toBeInTheDocument()
  expect(within(deStiut).getByRole('button', { name: /Dietă\s*1/ })).toBeInTheDocument()
  expect(within(deStiut).getByRole('button', { name: /Fără poze\s*1/ })).toBeInTheDocument()
  expect(within(deStiut).getByRole('button', { name: /Nu înoată\s*1/ })).toBeInTheDocument()
  expect(within(deStiut).queryByRole('button', { name: /Alergii/ })).not.toBeInTheDocument()

  const fara = cardFor('Copil Spec 520')
  expect(within(fara).getByText('Astm, inhalator în rucsac')).toBeInTheDocument()
  expect(within(fara).getByText('Fără lactoză')).toBeInTheDocument()
  expect(within(fara).getByText('Fără poze')).toBeInTheDocument()
  expect(within(fara).getByText('Nu înoată')).toBeInTheDocument()
  expect(within(fara).getByText('Ridică: Maria Pop, bunica')).toBeInTheDocument()

  const cu = cardFor('Copil Audit 152')
  expect(within(cu).queryByText('Fără poze')).not.toBeInTheDocument()
  expect(within(cu).queryByText(/Ridică/)).not.toBeInTheDocument()

  fireEvent.click(within(deStiut).getByRole('button', { name: /Nu înoată\s*1/ }))
  expect(within(deStiut).getByRole('button', { name: /Nu înoată\s*1/ })).toHaveAttribute(
    'aria-pressed',
    'true',
  )
  expect(screen.getByText('Copil Spec 520')).toBeInTheDocument()
  expect(screen.queryByText('Copil Audit 152')).not.toBeInTheDocument()
  expect(screen.queryByText('Parinte Spec 520')).not.toBeInTheDocument()

  fireEvent.click(within(deStiut).getByRole('button', { name: /Toți\s*3/ }))
  expect(screen.getByText('Copil Audit 152')).toBeInTheDocument()
})

test('fără nicio alertă, filtrul De știut are doar Toți', async () => {
  renderPage()
  await waitList()
  expect(
    within(screen.getByRole('group', { name: 'De știut' })).getAllByRole('button'),
  ).toHaveLength(1)
})

test('căutarea găsește după contact fără diacritice și golul are Șterge filtrele', async () => {
  enrolled.mockResolvedValue([
    person({
      enrollmentId: 'e-spec',
      nume: 'Copil Spec 520',
      fel: 'child',
      contactUrgenta: 'Ștefan Pop',
      telefonUrgenta: '0722000111',
    }),
    person({ enrollmentId: 'e-audit', nume: 'Copil Audit 152', fel: 'child' }),
    person({ enrollmentId: 'e-adult', nume: 'Parinte Spec 520', fel: 'adult' }),
  ])
  renderPage()
  await waitList()
  const search = screen.getByRole('searchbox', { name: /Caută participanți/ })
  fireEvent.change(search, { target: { value: 'stefan' } })
  expect(screen.getByText('Copil Spec 520')).toBeInTheDocument()
  expect(screen.queryByText('Copil Audit 152')).not.toBeInTheDocument()
  fireEvent.change(search, { target: { value: 'nimeni' } })
  expect(screen.getByText('Niciun participant pentru filtrele alese.')).toBeInTheDocument()
  fireEvent.click(screen.getByRole('button', { name: 'Șterge filtrele' }))
  expect(screen.getByText('Copil Audit 152')).toBeInTheDocument()
})

test('participanții sunt grupați pe vârstă, adulții la final', async () => {
  enrolled.mockResolvedValue([
    person({ enrollmentId: 'e-mic', nume: 'Copil Mic', fel: 'child', dataNasterii: '2020-05-01' }),
    person({
      enrollmentId: 'e-mare',
      nume: 'Copil Mare',
      fel: 'child',
      dataNasterii: '2012-05-01',
    }),
    person({ enrollmentId: 'e-adult', nume: 'Parinte Spec 520', fel: 'adult' }),
  ])
  renderPage()
  await waitList()
  const groups = screen.getAllByRole('region').map((r) => r.getAttribute('aria-label'))
  expect(groups).toEqual(['Sub 8 ani', '14 ani și peste', 'Adulți'])
})

test('filtrul Sosire arată doar copiii sosiți', async () => {
  participants.mockResolvedValue({
    participants: [
      {
        enrollmentId: 'e-spec',
        childName: 'Copil Spec 520',
        arrivedAt: '2026-10-01T08:00:00Z',
        departedAt: null,
      },
      { enrollmentId: 'e-audit', childName: 'Copil Audit 152', arrivedAt: null, departedAt: null },
    ],
    startsAt: '2026-10-01T00:00:00Z',
    endsAt: '2026-10-09T00:00:00Z',
    canShare: false,
  })
  renderPage()
  await waitList()
  const sosire = await screen.findByRole('group', { name: 'Sosire' })
  fireEvent.click(within(sosire).getByRole('button', { name: /Sosiți\s*1/ }))
  expect(screen.getByText('Copil Spec 520')).toBeInTheDocument()
  expect(screen.queryByText('Copil Audit 152')).not.toBeInTheDocument()
})

test('regulamentul taberei apare ca un card închis deasupra listei', async () => {
  camp.mockResolvedValue({
    title: 'Tabără audit 152',
    period_start: '2026-10-01',
    period_end: '2026-10-08',
    capacity: 3,
    rules: 'Casca e obligatorie.',
    rules_file_storage_path: null,
    rules_file_name: null,
    rules_file_content_type: null,
    rules_file_size_bytes: null,
  } as Awaited<ReturnType<typeof getTabaraDeEditat>>)
  renderPage()
  expect(await screen.findByRole('heading', { name: 'Regulament' })).toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'Citește regulamentul' })).toHaveAttribute(
    'aria-expanded',
    'false',
  )
  expect(screen.queryByText('Casca e obligatorie.')).not.toBeInTheDocument()
})

test('la antrenor linkurile duc în portalul antrenorului', async () => {
  auth.role = 'COACH'
  renderPage('/coach/camps')
  expect(await waitList()).toBeInTheDocument()
  expect(screen.getByRole('link', { name: /Înapoi la tabere/ })).toHaveAttribute(
    'href',
    '/coach/camps',
  )
  const child = cardFor('Copil Spec 520')
  expect(within(child).getByRole('link', { name: 'Cod QR pentru Copil Spec 520' })).toHaveAttribute(
    'href',
    '/coach/children/c-spec/qr',
  )
  expect(screen.getByRole('searchbox', { name: /Caută participanți/ })).toBeInTheDocument()
})

test('o tabără inexistentă arată un singur mesaj „Tabăra nu a fost găsită.”', async () => {
  camp.mockResolvedValue(null)
  enrolled.mockResolvedValue([])
  participants.mockRejectedValue(new Error('Nu ai acces la această tabără.'))
  renderPage('/coach/camps')
  expect(await screen.findByText('Tabăra nu a fost găsită.')).toBeInTheDocument()
  expect(screen.getByRole('link', { name: /Înapoi la tabere/ })).toHaveAttribute(
    'href',
    '/coach/camps',
  )
  expect(screen.queryByText('Niciun participant înscris încă.')).not.toBeInTheDocument()
  expect(screen.queryByRole('button', { name: 'Reîncearcă prezența' })).not.toBeInTheDocument()
  expect(screen.queryByText('Nu ai acces la această tabără.')).not.toBeInTheDocument()
})

test('dacă tabăra nu se poate citi, Reîncearcă repetă citirea', async () => {
  camp.mockRejectedValueOnce(new Error('offline'))
  enrolled.mockResolvedValue([])
  renderPage()
  expect(await screen.findByText('Nu am putut încărca tabăra.')).toBeInTheDocument()
  camp.mockResolvedValueOnce(null)
  fireEvent.click(screen.getByRole('button', { name: 'Reîncearcă' }))
  expect(await screen.findByText('Tabăra nu a fost găsită.')).toBeInTheDocument()
})

function withDeposit(clubId: string | null, patch: object = {}) {
  camp.mockResolvedValue({
    title: 'Tabără audit 152',
    period_start: '2099-10-01',
    period_end: '2099-10-08',
    club_id: clubId,
    coach_id: clubId ? null : 'club-1',
    ...patch,
  } as Awaited<ReturnType<typeof getTabaraDeEditat>>)
  vi.mocked(getCampDeposits).mockResolvedValue([
    { enrollmentId: 'e-spec', currency: 'RON', collected: 30000 },
  ])
}

const owed = {
  enrollmentId: 'e-old',
  campId: 'camp-1',
  participantName: 'Mara Spec',
  cancelledBy: 'ORGANIZER',
  cancelledAt: '2026-12-01T10:00:00Z',
  reason: 'Grup prea mic',
  currency: 'RON',
  collected: 30000,
  returned: 0,
  owed: 30000,
  owedRefundId: 'r1',
  undecided: 0,
  retained: 0,
  retainedReason: null,
  history: [],
} as unknown as CampCancellation

test.each([
  ['/club/camps', 'club-1'],
  ['/coach/camps', null],
] as const)(
  'the organizer in %s cancels with a reason and the amount to return',
  async (baza, clubId) => {
    withDeposit(clubId)
    vi.mocked(cancelCampEnrollment).mockResolvedValue({ changed: true, owed: 30000, undecided: 0 })
    renderPage(baza)
    await screen.findByRole('button', { name: 'Anulează înscrierea pentru Copil Spec 520' })
    expect(screen.getAllByRole('button', { name: /^Anulează înscrierea pentru/ })).toHaveLength(1)
    fireEvent.click(
      await screen.findByRole('button', { name: 'Anulează înscrierea pentru Copil Spec 520' }),
    )
    const dialog = await screen.findByRole('alertdialog')
    expect(dialog).toHaveTextContent(
      'Trebuie să îi restitui 300,00 lei, toți banii nerestituiți până acum.',
    )
    const confirm = within(dialog).getByRole('button', { name: 'Anulează înscrierea' })
    expect(confirm).toBeDisabled()
    fireEvent.change(within(dialog).getByRole('textbox', { name: 'Motiv' }), {
      target: { value: 'Grup prea mic' },
    })
    fireEvent.click(confirm)
    await waitFor(() =>
      expect(cancelCampEnrollment).toHaveBeenCalledWith({
        enrollmentId: 'e-spec',
        reason: 'Grup prea mic',
      }),
    )
  },
)

test('a fully returned deposit leaves nothing to return, and a double cancellation is explained', async () => {
  withDeposit('club-1')
  vi.mocked(getCampDeposits).mockResolvedValue([
    { enrollmentId: 'e-spec', currency: 'RON', collected: 0 },
  ])
  vi.mocked(cancelCampEnrollment).mockResolvedValue({ changed: false, owed: 0, undecided: 0 })
  renderPage()
  fireEvent.click(
    await screen.findByRole('button', { name: 'Anulează înscrierea pentru Copil Spec 520' }),
  )
  const dialog = await screen.findByRole('alertdialog')
  const told = vi.spyOn(toast, 'success')
  expect(dialog).toHaveTextContent('Nu ai nimic de restituit.')
  fireEvent.change(within(dialog).getByRole('textbox', { name: 'Motiv' }), {
    target: { value: 'Grup prea mic' },
  })
  fireEvent.click(within(dialog).getByRole('button', { name: 'Anulează înscrierea' }))
  await waitFor(() =>
    expect(told).toHaveBeenCalledWith(
      'Înscrierea era deja anulată. Anularea organizatorului este notată.',
    ),
  )
})

test('a coach allocated to a club camp cannot cancel or see refunds', async () => {
  withDeposit('club-1')
  renderPage('/coach/camps')
  await screen.findByText('Copil Spec 520')
  expect(screen.queryByRole('button', { name: /Anulează înscrierea/ })).not.toBeInTheDocument()
  expect(getCampCancellations).not.toHaveBeenCalled()
})

test.each([
  ['a coach invited to another coach’s camp', '/coach/camps', { coach_id: 'other-coach' }],
  ['an ended camp', '/club/camps', { club_id: 'club-1', period_end: '2020-01-01' }],
] as const)('cancelling is not offered for %s', async (_case, baza, patch) => {
  withDeposit(null, patch)
  renderPage(baza)
  await screen.findByText('Copil Spec 520')
  await screen.findByText(/Tabără audit 152/)
  expect(screen.queryByRole('button', { name: /Anulează înscrierea/ })).not.toBeInTheDocument()
  expect(getCampDeposits).not.toHaveBeenCalled()
})

test('a failed deposit read is explained and the buttons return after a retry', async () => {
  withDeposit('club-1')
  vi.mocked(getCampDeposits).mockRejectedValueOnce(new Error('offline'))
  renderPage()
  expect(await screen.findByRole('alert')).toHaveTextContent('Nu am putut verifica avansurile')
  expect(screen.queryByRole('button', { name: /Anulează înscrierea/ })).not.toBeInTheDocument()
  fireEvent.click(screen.getByRole('button', { name: 'Reîncearcă avansurile' }))
  expect(
    await screen.findByRole('button', { name: 'Anulează înscrierea pentru Copil Spec 520' }),
  ).toBeInTheDocument()
  expect(screen.queryByText(/Nu am putut verifica avansurile/)).not.toBeInTheDocument()
})

test('the open dialog follows a payment confirmed meanwhile', async () => {
  withDeposit('club-1')
  vi.mocked(getCampDeposits)
    .mockResolvedValueOnce([{ enrollmentId: 'e-spec', currency: 'RON', collected: 30000 }])
    .mockResolvedValue([{ enrollmentId: 'e-spec', currency: 'RON', collected: 120000 }])
  renderPage()
  fireEvent.click(
    await screen.findByRole('button', { name: 'Anulează înscrierea pentru Copil Spec 520' }),
  )
  expect(await screen.findByText('1.200,00 lei')).toBeInTheDocument()
})

test('a long refund list starts with three rows and opens fully', async () => {
  vi.mocked(getCampCancellations).mockResolvedValue(
    Array.from({ length: 12 }, (_, index) => ({
      ...owed,
      enrollmentId: `e-${index}`,
      participantName: `Copil ${index}`,
    })),
  )
  renderPage()
  expect(await screen.findByText('De restituit · 12')).toBeInTheDocument()
  expect(screen.getAllByRole('button', { name: /^Am restituit banii/ })).toHaveLength(3)
  fireEvent.click(screen.getByRole('button', { name: 'Vezi tot (12)' }))
  expect(screen.getAllByRole('button', { name: /^Am restituit banii/ })).toHaveLength(12)
  expect(screen.queryByRole('button', { name: /Vezi tot/ })).not.toBeInTheDocument()
})

test('a decided retention is shown to the organizer with its reason', async () => {
  vi.mocked(getCampCancellations).mockResolvedValue([
    { ...owed, owed: 0, owedRefundId: null, retained: 30000, retainedReason: 'Transport plătit' },
  ])
  renderPage()
  expect(await screen.findByText('Alte înscrieri anulate · 1')).toBeInTheDocument()
  expect(
    screen.getByText('Rămas la organizator: 300,00 lei. Motiv: Transport plătit'),
  ).toBeInTheDocument()
})

test('a camp cancelled after the participant withdrew is recorded once, without a refund', async () => {
  const withdrawn = { ...owed, cancelledBy: 'PARTICIPANT' as const, owed: 0, undecided: 30000 }
  vi.mocked(getCampCancellations)
    .mockResolvedValueOnce([withdrawn])
    .mockResolvedValue([{ ...withdrawn, organizerCancelledAt: '2026-12-17T10:00:00Z' }])
  vi.mocked(cancelCampEnrollment).mockResolvedValue({ changed: false, owed: 0, undecided: 30000 })
  renderPage()
  fireEvent.click(await screen.findByText('Alte înscrieri anulate · 1'))
  fireEvent.click(screen.getByText('Am anulat tabăra'))
  const dialog = await screen.findByRole('alertdialog', { name: 'Ai anulat toată tabăra?' })
  expect(dialog).toHaveTextContent('Mara Spec s-a retras primul.')
  const confirm = within(dialog).getByRole('button', { name: 'Da, am anulat tabăra' })
  expect(confirm).toBeDisabled()
  fireEvent.change(within(dialog).getByRole('textbox', { name: 'Motiv' }), {
    target: { value: 'Cazarea s-a închis' },
  })
  fireEvent.click(confirm)
  expect(
    await screen.findByText('Tabăra a fost anulată de organizator, 17 decembrie 2026'),
  ).toBeInTheDocument()
  expect(cancelCampEnrollment).toHaveBeenCalledWith({
    enrollmentId: 'e-old',
    reason: 'Cazarea s-a închis',
  })
  expect(screen.getByText('Anulată de participant, 1 decembrie 2026')).toBeInTheDocument()
  expect(screen.queryByText('Am anulat tabăra')).not.toBeInTheDocument()
  expect(confirmCampRefund).not.toHaveBeenCalled()
})

afterEach(() => onlineManager.setOnline(true))

test('a refund confirmed offline answers at once and never starts by itself', async () => {
  vi.mocked(getCampCancellations).mockResolvedValue([owed])
  vi.mocked(confirmCampRefund).mockRejectedValue(new Error('Nu am putut confirma restituirea.'))
  renderPage()
  fireEvent.click(await screen.findByRole('button', { name: /^Am restituit banii/ }))
  const dialog = await screen.findByRole('alertdialog')
  onlineManager.setOnline(false)
  fireEvent.click(within(dialog).getByRole('button', { name: 'Confirm restituirea' }))
  await waitFor(() => expect(within(dialog).getByRole('button', { name: 'Renunță' })).toBeEnabled())
  expect(confirmCampRefund).toHaveBeenCalledTimes(1)
  onlineManager.setOnline(true)
  fireEvent.click(within(dialog).getByRole('button', { name: 'Renunță' }))
  await waitFor(() => expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument())
  expect(confirmCampRefund).toHaveBeenCalledTimes(1)
})

test('money is confirmed as returned only after a second confirmation', async () => {
  vi.mocked(getCampCancellations).mockResolvedValue([
    owed,
    { ...owed, enrollmentId: 'e-x', participantName: 'Alt Copil', campId: 'camp-2' },
  ])
  vi.mocked(confirmCampRefund).mockResolvedValue(true)
  renderPage()
  expect(await screen.findByText('300,00 lei')).toBeInTheDocument()
  expect(screen.queryByText('Alt Copil')).not.toBeInTheDocument()
  fireEvent.click(screen.getByRole('button', { name: 'Am restituit banii, pentru Mara Spec' }))
  const dialog = await screen.findByRole('alertdialog')
  expect(dialog).toHaveTextContent('Confirm că am restituit 300,00 lei.')
  expect(dialog).toHaveTextContent('Motivul anulării: Grup prea mic')
  expect(confirmCampRefund).not.toHaveBeenCalled()
  fireEvent.click(within(dialog).getByRole('button', { name: 'Confirm restituirea' }))
  await waitFor(() => expect(confirmCampRefund).toHaveBeenCalledWith('r1'))
})

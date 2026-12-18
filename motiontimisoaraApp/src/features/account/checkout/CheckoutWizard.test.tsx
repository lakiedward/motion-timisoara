import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { beforeEach, expect, test, vi } from 'vitest'
import CheckoutWizard from './CheckoutWizard'
import { EnrollmentRequestError, type EnrollmentKind } from '@/api/checkout'
import type { Offering } from '../CheckoutPage'
import { TERMS_VERSION } from './checkout-acceptance'

const mocks = vi.hoisted(() => ({
  create: vi.fn(),
  validate: vi.fn(),
  children: vi.fn(),
  toast: { success: vi.fn(), message: vi.fn(), error: vi.fn() },
  navigate: vi.fn(),
  checkout: vi.fn(),
  payment: { ready: true, android: false },
}))
vi.mock('@/api/payments/checkout-session', () => ({ startStripeCheckout: mocks.checkout }))

vi.mock('@/api/checkout', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/api/checkout')>()),
  createEnrollment: mocks.create,
  validateEnrollment: mocks.validate,
}))
vi.mock('@/api/account', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/api/account')>()),
  getMyChildren: mocks.children,
}))
vi.mock('@/lib/auth-context', () => ({
  useAuth: () => ({ user: { id: 'parent', name: 'Părinte' } }),
}))
vi.mock('@/lib/stripe', () => ({ stripeConfigured: true }))
vi.mock('./usePaymentAdapter', () => ({
  usePaymentAdapter: () => ({ ...mocks.payment, adapter: { confirm: vi.fn() } }),
}))
vi.mock('sonner', () => ({ toast: mocks.toast }))
vi.mock('react-router-dom', async (importOriginal) => ({
  ...(await importOriginal<typeof import('react-router-dom')>()),
  useNavigate: () => mocks.navigate,
}))

function renderWizard(extra: Partial<Offering> = {}, kind: EnrollmentKind = 'CAMP') {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  })
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter>
        <CheckoutWizard
          kind={kind}
          offering={{
            id: 'camp-1',
            title: 'Tabără de munte',
            perSession: false,
            packages: [],
            coursePackages: [],
            ...extra,
          }}
          initialMethod="CARD"
        />
      </MemoryRouter>
    </QueryClientProvider>,
  )
}

test('camp deposit uses accepted amounts per participant and never starts a card payment', async () => {
  const user = userEvent.setup()
  const quote = { eligible: true, currency: 'RON', priceVersion: 'd'.repeat(64) }
  mocks.children.mockResolvedValue([
    { id: 'a', name: 'Ana' },
    { id: 'b', name: 'Bebe' },
  ])
  mocks.validate.mockResolvedValue({
    allowCash: true,
    cardAvailable: true,
    capacity: { available: 10 },
    results: [
      { ...quote, depositTermsVersion: 'v1', childId: 'a', amount: 15000, depositAmount: 3750 },
      { ...quote, childId: 'b', amount: 0, depositAmount: 0 },
    ],
    adult: {
      ...quote,
      adultProfileId: 'p',
      name: 'Maria',
      amount: 20000,
      depositTermsVersion: 'v1',
      depositAmount: 5000,
    },
  })
  renderWizard({
    depositRequired: true,
    depositTermsVersion: 'v1',
    depositTerms: { depositDue: 'Prima zi a taberei' },
  })
  for (const name of [/Ana/, /Bebe/, /Maria/])
    await user.click(await screen.findByRole('checkbox', { name }))
  await user.click(screen.getByRole('button', { name: 'Continuă' }))
  await user.click(screen.getByText('Condițiile avansului'))
  expect(screen.getByText(/primești înapoi tot ce ai plătit, inclusiv avansul/)).toBeVisible()
  expect(screen.getByText(/varianta mai favorabilă pentru tine/)).toBeVisible()
  expect(screen.getByText('Prima zi a taberei')).toBeVisible()
  expect(screen.getByText('Avans 87,50 lei')).toBeVisible()
  const next = screen.getByRole('button', { name: 'Continuă' })
  expect(next.closest('.max-sm\\:sticky')).toHaveClass('max-sm:bottom-0')
  expect(next).toBeDisabled()
  expect(screen.getByText(/Locul se rezervă la înscriere/)).toHaveTextContent(
    'Locul se rezervă la înscriere. Înscrierea devine activă după confirmarea plății integrale.',
  )
  expect(screen.getByText('Bebe · Gratuit')).toBeVisible()
  expect(screen.queryByText(/Card bancar/)).toBeNull()
  const terms = screen.getByRole('checkbox', { name: /accept condițiile avansului/ })
  expect(terms).not.toBeChecked()
  await user.click(screen.getByRole('checkbox', { name: /Confirm suma finală/ }))
  expect(next).toBeDisabled()
  await user.click(terms)
  await user.click(screen.getByRole('button', { name: 'Continuă' }))
  expect(screen.getByText('Rest după avans 262,50 lei')).toBeVisible()
  expect(screen.getByText(/Locul se rezervă la înscriere/)).toHaveTextContent(
    'Locul se rezervă la înscriere. Înscrierea devine activă după confirmarea plății integrale.',
  )
  expect(
    screen.getByText(/organizatorul confirmă separat avansul și restul în numerar/),
  ).toBeVisible()
  await user.click(screen.getByRole('button', { name: 'Înscriere cu obligație de plată' }))
  await waitFor(() =>
    expect(mocks.create).toHaveBeenCalledWith(
      expect.objectContaining({
        paymentMethod: 'CASH',
        includeSelf: true,
        acceptance: expect.objectContaining({
          depositTermsAccepted: true,
          depositTermsVersion: 'v1',
        }),
      }),
    ),
  )
  await waitFor(() =>
    expect(mocks.toast.success).toHaveBeenCalledWith(
      'Locul este rezervat. Plătește avansul în numerar organizatorului.',
    ),
  )
  expect(mocks.checkout).not.toHaveBeenCalled()
})
beforeEach(() => {
  vi.clearAllMocks()
  mocks.payment.ready = true
  mocks.payment.android = false
  mocks.children.mockResolvedValue([{ id: 'bebe', name: 'Bebe', birth_date: '2025-01-01' }])
  mocks.validate.mockResolvedValue({
    allowCash: false,
    capacity: { available: 10, requested: 1, sufficient: true },
    results: [
      {
        childId: 'bebe',
        name: 'Bebe',
        eligible: true,
        amount: 0,
        currency: 'RON',
        priceVersion: 'a'.repeat(64),
      },
    ],
  })
  mocks.create.mockResolvedValue({
    enrollmentId: 'enroll-1',
    enrollmentIds: ['enroll-1'],
    requiresPaymentIntent: false,
    prices: [{ childId: 'bebe', amount: 0, currency: 'RON' }],
  })
})

test('a free camp child can confirm Gratuit and enroll without card billing', async () => {
  mocks.validate.mockResolvedValue({
    allowCash: false,
    capacity: { available: 10, requested: 1, sufficient: true },
    results: [
      {
        childId: 'bebe',
        name: 'Bebe',
        eligible: true,
        amount: 0,
        currency: 'RON',
        priceVersion: 'a'.repeat(64),
      },
    ],
  })
  const user = userEvent.setup()
  renderWizard()
  await user.click(await screen.findByRole('checkbox', { name: /Bebe/ }))
  await user.click(screen.getByRole('button', { name: 'Continuă' }))
  expect(await screen.findAllByText('Gratuit')).toHaveLength(2)
  const finish = screen.getByRole('button', { name: 'Finalizează' })
  expect(finish.closest('.max-sm\\:sticky')).toHaveClass('max-sm:bottom-0')
  expect(finish).toBeDisabled()
  expect(screen.getByText('Total').parentElement).toHaveTextContent('Gratuit')
  await user.click(screen.getByRole('checkbox', { name: /Confirm că înscrierea este gratuită/ }))
  expect(screen.queryByRole('button', { name: 'Înscriere cu obligație de plată' })).toBeNull()
  expect(screen.getByRole('button', { name: 'Finalizează' })).toBeEnabled()
  expect(screen.queryByText('Facturare')).not.toBeInTheDocument()
  await user.click(screen.getByRole('button', { name: 'Finalizează' }))
  await waitFor(() => expect(mocks.create).toHaveBeenCalled())
  expect(mocks.create.mock.calls[0][0]).toMatchObject({
    paymentMethod: 'CARD',
    billingDetails: undefined,
    childIds: ['bebe'],
    includeSelf: false,
  })
  await waitFor(() =>
    expect(mocks.toast.success).toHaveBeenCalledWith(
      'Înscriere confirmată. Nu este nevoie de plată.',
    ),
  )
})

test.each([
  { kind: 'ACTIVITY', android: false },
  { kind: 'CAMP', android: false },
  { kind: 'COURSE', android: false },
  { kind: 'ACTIVITY', android: true },
] as const)(
  'offers cash before billing for a paid $kind (unavailable Android card: $android)',
  async ({ kind, android }) => {
    mocks.payment.android = android
    mocks.payment.ready = !android
    mocks.validate.mockResolvedValue({
      allowCash: true,
      capacity: { available: 10 },
      results: [
        {
          childId: 'bebe',
          eligible: true,
          amount: 10000,
          currency: 'RON',
          priceVersion: 'b'.repeat(64),
        },
      ],
    })
    const user = userEvent.setup()
    renderWizard({}, kind)
    await user.click(await screen.findByRole('checkbox', { name: /Bebe/ }))
    await user.click(screen.getByRole('button', { name: 'Continuă' }))
    const cash = screen.getByRole('radio', { name: /Cash, la antrenor/ })
    if (android) {
      expect(screen.getByRole('radio', { name: /Card bancar/ })).toBeDisabled()
      expect(cash).toBeChecked()
    } else {
      await user.click(cash)
    }
    await user.click(screen.getByRole('checkbox', { name: /Confirm suma finală/ }))
    await user.click(screen.getByRole('button', { name: 'Continuă' }))
    expect(screen.queryByText('Facturare')).not.toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Înscriere cu obligație de plată' }))
    await waitFor(() => expect(mocks.create).toHaveBeenCalled())
    expect(mocks.create.mock.calls[0][0]).toMatchObject({
      paymentMethod: 'CASH',
      billingDetails: undefined,
      childIds: ['bebe'],
    })
  },
)

test.each([true, false])(
  'an organizer without card payments disables the card option (cash allowed: %s)',
  async (allowCash) => {
    mocks.validate.mockResolvedValue({
      allowCash,
      cardAvailable: false,
      capacity: { available: 10 },
      results: [
        {
          childId: 'bebe',
          eligible: true,
          amount: 10000,
          currency: 'RON',
          priceVersion: 'c'.repeat(64),
        },
      ],
    })
    const user = userEvent.setup()
    renderWizard()
    await user.click(await screen.findByRole('checkbox', { name: /Bebe/ }))
    await user.click(screen.getByRole('button', { name: 'Continuă' }))
    const card = screen.getByRole('radio', {
      name: 'Card bancar (indisponibil — organizatorul nu primește încă plăți cu cardul)',
    })
    expect(card).toBeDisabled()
    if (allowCash) {
      expect(screen.getByRole('radio', { name: /Cash, la antrenor/ })).toBeChecked()
    } else {
      expect(card).not.toBeChecked()
      expect(screen.queryByRole('radio', { checked: true })).toBeNull()
      expect(screen.queryByText(/pagina securizată Stripe/)).toBeNull()
      expect(
        screen.getByText(/Nu există o metodă de plată disponibilă pentru această înscriere/),
      ).toBeInTheDocument()
    }
    await user.click(screen.getByRole('checkbox', { name: /Confirm suma finală/ }))
    expect(screen.getByRole('button', { name: 'Continuă' })).toHaveProperty('disabled', !allowCash)
  },
)

test('a parent can enroll themselves as an adult without selecting a child', async () => {
  mocks.validate.mockResolvedValue({
    allowCash: false,
    capacity: { available: 10, requested: 0, sufficient: true },
    results: [
      {
        childId: 'bebe',
        name: 'Bebe',
        eligible: true,
        amount: 80000,
        currency: 'RON',
        priceVersion: 'a'.repeat(64),
      },
    ],
    adult: {
      adultProfileId: 'parent',
      name: 'Părinte',
      eligible: true,
      amount: 0,
      currency: 'RON',
      priceVersion: 'b'.repeat(64),
    },
  })
  mocks.create.mockResolvedValue({
    enrollmentId: 'enroll-adult',
    enrollmentIds: ['enroll-adult'],
    requiresPaymentIntent: false,
    prices: [{ adultProfileId: 'parent', amount: 0, currency: 'RON' }],
  })
  const user = userEvent.setup()
  renderWizard()
  expect(await screen.findByText('Participanți')).toBeInTheDocument()
  await user.click(await screen.findByRole('checkbox', { name: /Mă înscriu și eu/ }))
  expect(screen.getByRole('checkbox', { name: /Bebe/ })).not.toBeChecked()
  await user.click(screen.getByRole('button', { name: 'Continuă' }))
  expect(await screen.findByText('Părinte')).toBeInTheDocument()
  expect(screen.getByText('Adult')).toBeInTheDocument()
  expect(screen.getByText('Total').parentElement).toHaveTextContent('Gratuit')
  await user.click(screen.getByRole('checkbox', { name: /Confirm că înscrierea este gratuită/ }))
  await user.click(screen.getByRole('button', { name: 'Finalizează' }))
  await waitFor(() => expect(mocks.create).toHaveBeenCalled())
  expect(mocks.create.mock.calls[0][0]).toMatchObject({
    includeSelf: true,
    childIds: [],
    paymentMethod: 'CARD',
  })
  expect(mocks.create.mock.calls[0][0].priceVersions).toMatchObject({
    parent: 'b'.repeat(64),
  })
})

test('a paid card order goes to one Stripe Checkout page for every saved enrollment', async () => {
  mocks.validate.mockResolvedValue({
    allowCash: false,
    capacity: { available: 10, requested: 1, sufficient: true },
    results: [
      {
        childId: 'bebe',
        name: 'Bebe',
        eligible: true,
        amount: 40000,
        currency: 'RON',
        priceVersion: 'a'.repeat(64),
      },
    ],
  })
  mocks.create.mockResolvedValue({
    enrollmentId: 'enroll-1',
    enrollmentIds: ['enroll-1'],
    requiresPaymentIntent: true,
    prices: [{ childId: 'bebe', amount: 40000, currency: 'RON' }],
  })
  mocks.checkout.mockResolvedValue('redirected')
  const user = userEvent.setup()
  renderWizard()
  await user.click(await screen.findByRole('checkbox', { name: /Bebe/ }))
  await user.click(screen.getByRole('button', { name: 'Continuă' }))
  await user.click(await screen.findByRole('checkbox', { name: /Confirm suma finală/ }))
  await user.click(screen.getByRole('button', { name: 'Continuă' }))
  const values = ['Părinte Audit', 'audit@example.test', 'Strada Audit 1', 'Timișoara', '300001']
  for (const [index, field] of screen.getAllByRole('textbox').entries()) {
    await user.clear(field)
    await user.type(field, values[index])
  }
  await user.click(screen.getByRole('button', { name: 'Continuă' }))
  expect(await screen.findByText(/Plătești pe pagina securizată Stripe/)).toBeInTheDocument()
  await user.click(screen.getByRole('button', { name: /^Plătește 400,00 lei pe Stripe$/ }))
  await waitFor(() => expect(mocks.checkout).toHaveBeenCalledWith(['enroll-1']))
  expect(await screen.findByRole('button', { name: /Te ducem la Stripe/ })).toBeDisabled()
  expect(mocks.navigate).not.toHaveBeenCalled()
})

test('the order carries the accepted terms version and rules fingerprint, and changed rules ask for consent again', async () => {
  mocks.create.mockRejectedValueOnce(
    new EnrollmentRequestError('Regulamentul ofertei s-a schimbat.', 'RULES_CHANGED'),
  )
  const user = userEvent.setup()
  renderWizard({ rulesFingerprint: 'text:abc' })
  await user.click(await screen.findByRole('checkbox', { name: /Bebe/ }))
  await user.click(screen.getByRole('button', { name: 'Continuă' }))
  await user.click(await screen.findByRole('checkbox', { name: /Confirm că înscrierea este gratuită/ }))
  await user.click(screen.getByRole('button', { name: 'Finalizează' }))
  await waitFor(() => expect(mocks.create).toHaveBeenCalled())
  expect(mocks.create.mock.calls[0][0].acceptance).toEqual({
    termsVersion: TERMS_VERSION,
    rulesFingerprint: 'text:abc',
  })
  await waitFor(() =>
    expect(mocks.toast.error).toHaveBeenCalledWith('Regulamentul ofertei s-a schimbat.'),
  )
  expect(screen.getByRole('checkbox', { name: /Confirm că înscrierea este gratuită/ })).not.toBeChecked()
  expect(screen.getByRole('button', { name: 'Finalizează' })).toBeDisabled()
})

test('a course with packages sells only its packages and sends the chosen package', async () => {
  mocks.validate.mockResolvedValue({
    allowCash: true,
    capacity: { available: 10, requested: 1, sufficient: true },
    results: [
      {
        childId: 'bebe',
        name: 'Bebe',
        eligible: true,
        amount: 18000,
        currency: 'RON',
        priceVersion: 'b'.repeat(64),
      },
    ],
  })
  const user = userEvent.setup()
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  })
  render(
    <QueryClientProvider client={client}>
      <MemoryRouter>
        <CheckoutWizard
          kind="COURSE"
          offering={{
            id: 'course-1',
            title: 'Înot',
            perSession: true,
            packages: [5, 10, 20],
            currency: 'RON',
            coursePackages: [
              {
                id: 'pkg-8',
                position: 0,
                sessions: 8,
                price: 32000,
                validity: 'NONE',
                validity_days: null,
              },
              {
                id: 'pkg-4',
                position: 1,
                sessions: 4,
                price: 18000,
                validity: 'NONE',
                validity_days: null,
              },
            ],
          }}
          initialMethod="CASH"
        />
      </MemoryRouter>
    </QueryClientProvider>,
  )
  const eight = await screen.findByRole('radio', { name: /8 ședințe/ })
  expect(eight).toBeChecked()
  expect(screen.queryByRole('button', { name: '10 ședințe' })).not.toBeInTheDocument()
  expect(screen.queryByLabelText('Altul')).not.toBeInTheDocument()
  await waitFor(() =>
    expect(mocks.validate).toHaveBeenLastCalledWith('COURSE', 'course-1', ['bebe'], {
      sessions: 8,
      packageId: 'pkg-8',
    }),
  )
  await user.click(screen.getByRole('radio', { name: /4 ședințe/ }))
  await waitFor(() =>
    expect(mocks.validate).toHaveBeenLastCalledWith('COURSE', 'course-1', ['bebe'], {
      sessions: 4,
      packageId: 'pkg-4',
    }),
  )
  await user.click(await screen.findByRole('checkbox', { name: /Bebe/ }))
  await user.click(screen.getByRole('button', { name: 'Continuă' }))
  await user.click(await screen.findByRole('checkbox', { name: /Confirm suma finală/ }))
  await user.click(screen.getByRole('button', { name: 'Continuă' }))
  expect(await screen.findByText(/pachet de 4 ședințe/)).toBeInTheDocument()
  await user.click(screen.getByRole('button', { name: 'Înscriere cu obligație de plată' }))
  await waitFor(() => expect(mocks.create).toHaveBeenCalled())
  expect(mocks.create.mock.calls[0][0]).toMatchObject({
    kind: 'COURSE',
    paymentMethod: 'CASH',
    coursePackageId: 'pkg-4',
  })
  expect(mocks.create.mock.calls[0][0]).not.toHaveProperty('sessionPackageSize')
})

test.each(['COURSE', 'ACTIVITY'] as const)(
  'blocks an overage participant in %s checkout and allows an eligible participant',
  async (kind) => {
    const reason = 'Vârsta maximă pentru Alex este de 12 ani.'
    const year = new Date().getFullYear()
    mocks.children.mockResolvedValue([
      { id: 'overage', name: 'Alex', birth_date: `${year - 13}-01-01` },
      { id: 'eligible', name: 'Dana', birth_date: `${year - 12}-01-01` },
    ])
    mocks.validate.mockResolvedValue({
      allowCash: true,
      capacity: { available: null, requested: 1, sufficient: true },
      results: [
        { childId: 'overage', eligible: false, severity: 'error', reason },
        {
          childId: 'eligible',
          eligible: true,
          amount: 0,
          currency: 'RON',
          priceVersion: 'a'.repeat(64),
        },
      ],
    })

    const user = userEvent.setup()
    renderWizard({}, kind)
    expect(await screen.findByText(reason)).toBeInTheDocument()
    expect(screen.getByRole('checkbox', { name: /Alex/ })).toBeDisabled()
    expect(screen.getByRole('button', { name: 'Continuă' })).toBeDisabled()
    expect(screen.queryByText('Mă înscriu și eu')).not.toBeInTheDocument()
    await user.click(screen.getByRole('checkbox', { name: /Dana/ }))
    expect(screen.getByRole('button', { name: 'Continuă' })).toBeEnabled()
    expect(mocks.create).not.toHaveBeenCalled()
  },
)

test.each(['child', 'adult'])(
  'resume existing %s card payment after deposit configuration',
  async (who) => {
    const user = userEvent.setup()
    const prior = {
      eligible: true,
      amount: 40000,
      currency: 'RON',
      priceVersion: 'old-card',
      severity: 'warning',
      depositAmount: 0,
    }
    const current = {
      eligible: true,
      amount: 40000,
      currency: 'RON',
      priceVersion: 'new-deposit',
      depositAmount: 10000,
    }
    mocks.validate.mockResolvedValue({
      allowCash: true,
      cardAvailable: true,
      capacity: { available: 10 },
      results: [{ childId: 'bebe', name: 'Bebe', ...(who === 'child' ? prior : current) }],
      adult: { adultProfileId: 'parent', name: 'Maria', ...(who === 'adult' ? prior : current) },
    })
    renderWizard({ depositRequired: true })
    const child = await screen.findByRole('checkbox', { name: /Bebe/ })
    const adult = await screen.findByRole('checkbox', { name: /Maria/ })
    await user.click(child)
    await user.click(adult)
    expect(screen.getByText(/debifează participanții cu avans/)).toBeVisible()
    expect(screen.getByRole('button', { name: 'Continuă' })).toBeDisabled()
    const deposit = who === 'child' ? adult : child
    expect(deposit).toHaveAccessibleName(/Cu avans/)
    const validations = mocks.validate.mock.calls.length
    await user.click(screen.getByRole('button', { name: 'Modifică selecția' }))
    await waitFor(() => expect(deposit).toHaveFocus())
    expect(child).toBeChecked()
    expect(adult).toBeChecked()
    expect(mocks.validate).toHaveBeenCalledTimes(validations)
    await user.click(deposit)
    expect(screen.queryByText(/debifează participanții/)).not.toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Continuă' }))
    expect(screen.getByRole('radio', { name: /Card bancar/ })).toBeChecked()
    expect(screen.getByRole('radio', { name: /Cash, la antrenor/ })).toBeDisabled()
    await user.click(screen.getByRole('checkbox', { name: /Confirm suma finală/ }))
    await user.click(screen.getByRole('button', { name: 'Continuă' }))
    expect(screen.getAllByRole('textbox').length).toBeGreaterThan(0)
    expect(mocks.checkout).not.toHaveBeenCalled()
    expect(mocks.create).not.toHaveBeenCalled()
  },
)

test('retry a missing price without clearing selected participants', async () => {
  const user = userEvent.setup()
  mocks.validate.mockResolvedValue({
    allowCash: true,
    capacity: { available: 10 },
    results: [{ childId: 'bebe', name: 'Bebe', eligible: true }],
  })
  renderWizard()
  const child = await screen.findByRole('checkbox', { name: /Bebe/ })
  await user.click(child)
  const retry = await screen.findByRole('button', { name: 'Verifică din nou' })
  const before = mocks.validate.mock.calls.length
  mocks.validate.mockResolvedValue({
    allowCash: true,
    capacity: { available: 10 },
    results: [
      {
        childId: 'bebe',
        name: 'Bebe',
        eligible: true,
        amount: 0,
        currency: 'RON',
        priceVersion: 'updated',
      },
    ],
  })
  await user.click(retry)
  await waitFor(() => expect(screen.getByRole('button', { name: 'Continuă' })).toBeEnabled())
  expect(child).toBeChecked()
  expect(mocks.validate).toHaveBeenCalledTimes(before + 1)
})

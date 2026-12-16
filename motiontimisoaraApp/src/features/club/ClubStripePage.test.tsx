import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { vi } from 'vitest'

import ClubStripePage from './ClubStripePage'
import { ClubActingContext } from '@/features/own-club/club-acting'
import { getMyClub, type Club } from '@/api/club'
import {
  getStripeDashboardLink,
  refreshStripeStatus,
  startStripeOnboarding,
} from '@/api/stripe-connect'

vi.mock('@/api/club', () => ({
  getMyClub: vi.fn(),
}))

vi.mock('@/api/stripe-connect', async (importOriginal) => {
  // isStripeUnavailable decides whether a failure renders as a pending platform
  // or as an error toast, so the real guard has to survive the mock.
  const actual = await importOriginal<typeof import('@/api/stripe-connect')>()
  return {
    isStripeUnavailable: actual.isStripeUnavailable,
    getStripeDashboardLink: vi.fn(),
    refreshStripeStatus: vi.fn(),
    startStripeOnboarding: vi.fn(),
  }
})

const mockedGetMyClub = vi.mocked(getMyClub)
const mockedStart = vi.mocked(startStripeOnboarding)
const mockedDashboard = vi.mocked(getStripeDashboardLink)
const mockedRefresh = vi.mocked(refreshStripeStatus)

beforeEach(() => {
  vi.clearAllMocks()
})

let lastQueryClient: QueryClient

function renderPage(path = '/club/stripe') {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  })
  lastQueryClient = queryClient
  return render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={[path]}>
        <ClubStripePage />
      </MemoryRouter>
    </QueryClientProvider>,
  )
}

function club(overrides: Partial<Club> = {}): Club {
  return {
    id: 'club-1',
    name: 'Club Audit Motion',
    owner_user_id: 'owner',
    approved_at: '2026-09-01T00:00:00Z',
    approved_by: null,
    rejected_at: null,
    rejected_by: null,
    rejection_kind: null,
    rejection_reason: null,
    city: 'Timișoara',
    address: null,
    anaf_checked_name: null,
    anaf_verified_at: null,
    bank_account: null,
    bank_name: null,
    company_address: null,
    company_cui: null,
    company_name: null,
    company_reg_number: null,
    county: null,
    lat: null,
    lng: null,
    created_at: '2026-01-01T00:00:00Z',
    description: null,
    email: null,
    hero_photo_storage_path: null,
    hidden_from_public: false,
    logo_storage_path: null,
    phone: null,
    public_email: null,
    public_email_consent: false,
    stripe_account_id: null,
    stripe_charges_enabled: false,
    stripe_onboarding_complete: false,
    stripe_payouts_enabled: false,
    website: null,
    ...overrides,
  }
}

test('setup page shows Neconfigurat and starts onboarding on click', async () => {
  mockedGetMyClub.mockResolvedValue(club())
  mockedStart.mockResolvedValue('https://connect.stripe.com/setup/test')
  const assign = vi.fn()
  vi.stubGlobal('location', { ...window.location, assign })

  renderPage()
  expect(await screen.findByRole('heading', { name: 'Configurare plăți' })).toBeInTheDocument()
  expect(screen.getByText('Neconfigurat')).toBeInTheDocument()
  await userEvent.click(screen.getByRole('button', { name: /configurează stripe/i }))
  expect(mockedStart).toHaveBeenCalled()
  expect(assign).toHaveBeenCalledWith('https://connect.stripe.com/setup/test')
  vi.unstubAllGlobals()
})

test('refresh route starts a new onboarding link instead of only refreshing status', async () => {
  mockedGetMyClub.mockResolvedValue(club())
  mockedStart.mockResolvedValue('https://connect.stripe.com/setup/refresh')
  const assign = vi.fn()
  vi.stubGlobal('location', { ...window.location, assign })

  renderPage('/club/stripe/onboarding/refresh')
  await waitFor(() => expect(mockedStart).toHaveBeenCalled())
  expect(assign).toHaveBeenCalledWith('https://connect.stripe.com/setup/refresh')
  expect(mockedRefresh).not.toHaveBeenCalled()
  vi.unstubAllGlobals()
})

test('return route refreshes Connect status and does not start onboarding', async () => {
  mockedGetMyClub.mockResolvedValue(club())
  mockedRefresh.mockResolvedValue({
    hasAccount: true,
    onboardingComplete: false,
    chargesEnabled: false,
    payoutsEnabled: false,
    requiresAction: true,
  })

  renderPage('/club/stripe/onboarding/complete')
  expect(await screen.findByRole('heading', { name: 'Configurare plăți' })).toBeInTheDocument()
  await waitFor(() => expect(mockedRefresh).toHaveBeenCalledWith(undefined))
  expect(mockedStart).not.toHaveBeenCalled()
})

test('configured club offers the Stripe dashboard link', async () => {
  mockedGetMyClub.mockResolvedValue(club({ stripe_onboarding_complete: true }))
  mockedDashboard.mockResolvedValue({ url: 'https://dashboard.stripe.com/test' })
  const assign = vi.fn()
  vi.stubGlobal('location', { ...window.location, assign })

  renderPage()
  expect(await screen.findByText('Configurat')).toBeInTheDocument()
  await userEvent.click(screen.getByRole('button', { name: /deschide dashboard stripe/i }))
  expect(mockedDashboard).toHaveBeenCalled()
  expect(assign).toHaveBeenCalledWith('https://dashboard.stripe.com/test')
  vi.unstubAllGlobals()
})

test('the panel leaves the shared my-club cache holding the full club row', async () => {
  // Eight other club pages read the whole club row from ['my-club']. If this
  // screen cached its own narrowed { label, complete } shape under that key,
  // they would read undefined for club.id for as long as it stayed fresh.
  mockedGetMyClub.mockResolvedValue(club())

  renderPage()
  await screen.findByRole('heading', { name: 'Configurare plăți' })

  const cached = lastQueryClient.getQueryData(['my-club']) as Club
  expect(cached).toMatchObject({ id: 'club-1', name: 'Club Audit Motion', owner_user_id: 'owner' })
  expect(cached).not.toHaveProperty('label')
  expect(cached).not.toHaveProperty('complete')
})

test('return route says it is verifying instead of showing Neconfigurat meanwhile', async () => {
  mockedGetMyClub.mockResolvedValue(club())
  mockedRefresh.mockReturnValue(new Promise(() => {}))

  renderPage('/club/stripe/onboarding/complete')
  expect(await screen.findByText('Verificăm contul la Stripe…')).toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'Configurează Stripe' })).toBeDisabled()
})

test('return route confirms an active account', async () => {
  mockedGetMyClub
    .mockResolvedValueOnce(club())
    .mockResolvedValue(club({ stripe_onboarding_complete: true }))
  mockedRefresh.mockResolvedValue({
    hasAccount: true,
    onboardingComplete: true,
    chargesEnabled: true,
    payoutsEnabled: true,
    requiresAction: false,
  })

  renderPage('/club/stripe/onboarding/complete')
  expect(await screen.findByText('Gata! Plățile cu cardul sunt active.')).toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'Deschide dashboard Stripe' })).toBeEnabled()
})

test('return route asks to continue when Stripe still needs data', async () => {
  mockedGetMyClub.mockResolvedValue(club())
  mockedRefresh.mockResolvedValue({
    hasAccount: true,
    onboardingComplete: false,
    chargesEnabled: false,
    payoutsEnabled: false,
    requiresAction: true,
  })

  renderPage('/club/stripe/onboarding/complete')
  expect(await screen.findByText('Stripe mai are nevoie de câteva date.')).toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'Continuă configurarea' })).toBeEnabled()
})

test('a failed verification shows an inline error that retries the verification', async () => {
  mockedGetMyClub.mockResolvedValue(club())
  mockedRefresh.mockRejectedValueOnce(new Error('Nu am putut verifica contul Stripe.'))
  mockedRefresh.mockResolvedValue({
    hasAccount: true,
    onboardingComplete: false,
    chargesEnabled: false,
    payoutsEnabled: false,
    requiresAction: true,
  })

  renderPage('/club/stripe/onboarding/complete')
  expect(await screen.findByRole('alert')).toHaveTextContent('Nu am putut verifica contul Stripe.')
  await userEvent.click(screen.getByRole('button', { name: /reîncearcă/i }))
  await waitFor(() => expect(mockedRefresh).toHaveBeenCalledTimes(2))
  expect(mockedStart).not.toHaveBeenCalled()
  expect(await screen.findByText('Stripe mai are nevoie de câteva date.')).toBeInTheDocument()
})

test('refresh route explains the expired link while it fetches a new one', async () => {
  mockedGetMyClub.mockResolvedValue(club())
  mockedStart.mockReturnValue(new Promise(() => {}))

  renderPage('/club/stripe/onboarding/refresh')
  expect(
    await screen.findByText('Linkul Stripe a expirat. Te ducem înapoi la Stripe…'),
  ).toBeInTheDocument()
})

test('a failed new link on the refresh route shows an inline error with retry', async () => {
  mockedGetMyClub.mockResolvedValue(club())
  mockedStart.mockRejectedValueOnce(new Error('Linkul Stripe nu a putut fi generat.'))
  mockedStart.mockResolvedValue('https://connect.stripe.com/setup/again')
  const assign = vi.fn()
  vi.stubGlobal('location', { ...window.location, assign })

  renderPage('/club/stripe/onboarding/refresh')
  expect(await screen.findByRole('alert')).toHaveTextContent('Linkul Stripe nu a putut fi generat.')
  await userEvent.click(screen.getByRole('button', { name: /reîncearcă/i }))
  await waitFor(() => expect(assign).toHaveBeenCalledWith('https://connect.stripe.com/setup/again'))
  vi.unstubAllGlobals()
})

test('a club load failure offers a retry', async () => {
  mockedGetMyClub.mockRejectedValueOnce(new Error('boom'))
  mockedGetMyClub.mockResolvedValue(club())

  renderPage()
  expect(await screen.findByRole('alert')).toHaveTextContent('Nu am putut încărca clubul.')
  await userEvent.click(screen.getByRole('button', { name: /reîncearcă/i }))
  expect(await screen.findByRole('heading', { name: 'Configurare plăți' })).toBeInTheDocument()
})

test('a coach who owns the club verifies the Stripe return as club', async () => {
  mockedGetMyClub.mockResolvedValue(club())
  mockedRefresh.mockResolvedValue({
    hasAccount: true,
    onboardingComplete: true,
    chargesEnabled: true,
    payoutsEnabled: true,
    requiresAction: false,
  })
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={['/club/stripe/onboarding/complete']}>
        <ClubActingContext.Provider value="club">
          <ClubStripePage />
        </ClubActingContext.Provider>
      </MemoryRouter>
    </QueryClientProvider>,
  )
  await waitFor(() => expect(mockedRefresh).toHaveBeenCalledWith('club'))
  expect(mockedStart).not.toHaveBeenCalled()
})

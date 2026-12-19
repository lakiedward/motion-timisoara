import { act, waitFor } from '@testing-library/react'
import { vi } from 'vitest'
import { fireEvent, render, screen } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { MemoryRouter } from 'react-router-dom'

import CheckoutPage from './CheckoutPage'
import { EnrollmentRequestError } from '@/api/checkout'
import { getActivity, getCourse } from '@/api/public'

vi.mock('@/api/public', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/api/public')>()),
  getActivity: vi.fn(),
  getCourse: vi.fn(),
}))

vi.mock('@/api/course-packages', () => ({ getCoursePackages: vi.fn(() => Promise.resolve([])) }))

let utilizator: { id: string; role: string } | null = null
vi.mock('@/lib/auth-context', () => ({ useAuth: () => ({ user: utilizator }) }))

function deseneaza(url = '/account/checkout?kind=ACTIVITY&id=act-1') {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={[url]}>
        <CheckoutPage />
      </MemoryRouter>
    </QueryClientProvider>,
  )
  return qc
}

test.each(['COACH', 'CLUB', 'ADMIN'])(
  'contul %s nu intră în pașii de înscriere și primește explicația în română',
  (role) => {
    utilizator = { id: 'u-1', role }
    deseneaza()
    expect(
      screen.getByRole('heading', { name: 'Înscrierile se fac dintr-un cont de părinte.' }),
    ).toBeInTheDocument()
    expect(screen.getByText(/nu este de părinte/)).toBeInTheDocument()
    expect(screen.queryByText(/Only parents/)).not.toBeInTheDocument()
    expect(vi.mocked(getActivity)).not.toHaveBeenCalled()
  },
)

test('o cădere de rețea la citirea cursului arată eroare cu reîncercare, nu „nu am găsit”', async () => {
  utilizator = { id: 'p-1', role: 'PARENT' }
  vi.mocked(getCourse).mockRejectedValueOnce(new Error('offline')).mockResolvedValueOnce(null)
  deseneaza('/account/checkout?kind=COURSE&id=curs-1')
  expect(await screen.findByText('Nu am putut încărca oferta.')).toBeInTheDocument()
  expect(screen.queryByText(/Nu am găsit acest program/)).not.toBeInTheDocument()
  fireEvent.click(screen.getByRole('button', { name: 'Reîncearcă' }))
  expect(await screen.findByText(/Nu am găsit acest program/)).toBeInTheDocument()
})

const api = vi.hoisted(() => ({
  getCheckoutCamp: vi.fn(),
  validateEnrollment: vi.fn(),
  createEnrollment: vi.fn(),
}))
vi.mock('@/api/checkout', async (original) => ({
  ...(await original<typeof import('@/api/checkout')>()),
  ...api,
}))
vi.mock('@/api/account', async (original) => ({
  ...(await original<typeof import('@/api/account')>()),
  getMyChildren: async () => [{ id: 'a', name: 'Ana' }],
}))
vi.mock('./checkout/usePaymentAdapter', () => ({ usePaymentAdapter: () => ({ ready: false }) }))
test.each(['success', 'offer', 'validation'])(
  'refreshes camp and quote and requires fresh consent after terms change (%s)',
  async (failure) => {
    vi.clearAllMocks()
    utilizator = { id: 'p', role: 'PARENT' }
    let version = 'v1'
    api.getCheckoutCamp.mockImplementation(async () => ({
      id: 'c',
      title: 'Tabără',
      deposit_mode: 'PERCENT',
      deposit_value: 25,
      deposit_terms: { depositDue: version },
      deposit_terms_version: version,
    }))
    api.validateEnrollment.mockImplementation(async () => ({
      allowCash: true,
      capacity: { available: 10 },
      adult: {
        eligible: true,
        adultProfileId: 'p',
        name: 'Maria',
        amount: 12000,
        depositAmount: 3000,
        currency: 'RON',
        priceVersion: 'b'.repeat(64),
        depositTermsVersion: version,
      },
      results: [
        {
          eligible: true,
          childId: 'a',
          amount: 10000,
          depositAmount: 2500,
          currency: 'RON',
          priceVersion: 'd'.repeat(64),
          depositTermsVersion: version,
        },
      ],
    }))
    const qc = deseneaza('/account/checkout?kind=CAMP&id=c')
    fireEvent.click(await screen.findByRole('checkbox', { name: /Ana/ }))
    fireEvent.click(await screen.findByRole('checkbox', { name: /Maria/ }))
    const next = () => screen.getByRole('button', { name: 'Continuă' })
    await waitFor(() => expect(next()).toBeEnabled())
    fireEvent.click(next())
    const consent = () => screen.getByRole('checkbox', { name: /Confirm suma/ })
    const terms = () => screen.getByRole('checkbox', { name: /accept condițiile avansului/ })
    expect(terms()).not.toBeChecked()
    fireEvent.click(consent())
    expect(next()).toBeDisabled()
    expect(screen.getByText('Bifează condițiile avansului ca să continui.')).toBeVisible()
    fireEvent.click(terms())
    expect(next()).toBeEnabled()
    version = 'v2'
    await act(async () => {
      await qc.invalidateQueries({ queryKey: ['validate-enrollment'] })
    })
    expect(await screen.findByText(/condițiile avansului s-au schimbat/)).toBeVisible()
    expect(next()).toBeDisabled()
    const calls = api.validateEnrollment.mock.calls.length
    if (failure === 'offer') api.getCheckoutCamp.mockRejectedValueOnce(new Error('offline'))
    if (failure === 'validation') api.validateEnrollment.mockRejectedValueOnce(new Error('offline'))
    fireEvent.click(screen.getByRole('button', { name: 'Verifică din nou' }))
    if (failure !== 'success') {
      const retry = await screen.findByRole('button', { name: 'Reîncearcă' })
      expect(next()).toBeDisabled()
      for (const name of [/Ana/, /Maria/])
        expect(screen.getByRole('checkbox', { name })).toBeChecked()
      fireEvent.click(retry)
    }
    await waitFor(() => expect(next()).toBeEnabled())
    expect(api.getCheckoutCamp).toHaveBeenCalledTimes(failure === 'success' ? 2 : 3)
    for (const name of [/Ana/, /Maria/])
      expect(screen.getByRole('checkbox', { name })).toBeChecked()
    expect(api.validateEnrollment.mock.calls.length).toBeGreaterThan(calls)
    fireEvent.click(next())
    fireEvent.click(screen.getByText('Termene și neplată'))
    expect(screen.getByText('v2')).toBeVisible()
    expect(consent()).not.toBeChecked()
    expect(terms()).not.toBeChecked()
    fireEvent.click(consent())
    expect(next()).toBeDisabled()
    fireEvent.click(terms())
    expect(next()).toBeEnabled()
  },
)

test.each(['PRICE_CHANGED', 'DEPOSIT_TERMS_CHANGED'])(
  'serverul refuză cu %s: prețul și condițiile se recitesc, bifele se golesc, participanții rămân',
  async (code) => {
    vi.clearAllMocks()
    utilizator = { id: 'p', role: 'PARENT' }
    let version = 'v1'
    api.getCheckoutCamp.mockImplementation(async () => ({
      id: 'c',
      title: 'Tabără',
      deposit_mode: 'PERCENT',
      deposit_value: 25,
      deposit_terms: {
        nonpayment: 'Locul se eliberează.',
        cancellation: version === 'v1' ? 'Se rețin 20 lei.' : 'Se rețin 90 lei.',
        refund: 'În 5 zile.',
      },
      deposit_terms_version: version,
    }))
    api.validateEnrollment.mockImplementation(async () => ({
      allowCash: true,
      capacity: { available: 10 },
      results: [
        {
          eligible: true,
          childId: 'a',
          amount: version === 'v1' ? 10000 : 12000,
          depositAmount: 2500,
          currency: 'RON',
          priceVersion: version.repeat(32),
          depositTermsVersion: version,
        },
      ],
    }))
    api.createEnrollment.mockImplementation(async () => {
      version = 'v2'
      throw new EnrollmentRequestError('S-a schimbat. Verifică din nou.', code)
    })
    deseneaza('/account/checkout?kind=CAMP&id=c')
    fireEvent.click(await screen.findByRole('checkbox', { name: /Ana/ }))
    const next = () => screen.getByRole('button', { name: 'Continuă' })
    await waitFor(() => expect(next()).toBeEnabled())
    fireEvent.click(next())
    expect(screen.getByText('Se rețin 20 lei.')).toBeVisible()
    expect(screen.getByText('În 5 zile.')).toBeVisible()
    expect(screen.getByText('Locul se eliberează.')).not.toBeVisible()
    const consent = () => screen.getByRole('checkbox', { name: /Confirm suma/ })
    const terms = () => screen.getByRole('checkbox', { name: /accept condițiile avansului/ })
    fireEvent.click(consent())
    fireEvent.click(terms())
    fireEvent.click(next())
    fireEvent.click(screen.getByRole('button', { name: 'Înscriere cu obligație de plată' }))

    expect(await screen.findByText('Se rețin 90 lei.')).toBeVisible()
    expect(screen.queryByText('Se rețin 20 lei.')).not.toBeInTheDocument()
    await waitFor(() => expect(screen.getAllByText(/120,00 lei/).length).toBeGreaterThan(0))
    expect(consent()).not.toBeChecked()
    expect(terms()).not.toBeChecked()
    expect(next()).toBeDisabled()
    expect(screen.getAllByText(/Ana/).length).toBeGreaterThan(0)

    fireEvent.click(consent())
    fireEvent.click(terms())
    fireEvent.click(next())
    fireEvent.click(screen.getByRole('button', { name: 'Înscriere cu obligație de plată' }))
    await waitFor(() => expect(api.createEnrollment).toHaveBeenCalledTimes(2))
    expect(api.createEnrollment.mock.calls[1][0]).toMatchObject({
      childIds: ['a'],
      acceptance: { depositTermsAccepted: true, depositTermsVersion: 'v2' },
    })
  },
)

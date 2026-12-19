import './camp-form-page-mocks'
import { fireEvent, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { toast } from 'sonner'
import { vi } from 'vitest'

import {
  CampDepositTermsConflictError,
  getCategoriile,
  getPreturilePeVarsta,
  getTabaraDeEditat,
  saveCampOffer,
} from '@/api/camps-admin'
import { PORTALE, TABARA, configureCampFormMocks, renderForm } from './camp-form-page-helpers'

vi.mock('../deposit', async (original) => ({
  ...(await original<typeof import('../deposit')>()),
  CAMP_DEPOSIT_LAUNCHED: true,
}))

const RETRAGERE = 'Ce se întâmplă dacă participantul se retrage?'

function camp(terms: Record<string, string>, revision = 'r1') {
  return {
    ...TABARA,
    pricing_mode: 'by_age',
    allow_cash: true,
    deposit_mode: 'PERCENT',
    deposit_value: 25,
    deposit_terms: terms,
    deposit_terms_revision: revision,
  } as never
}

async function openCosts(baza: string, terms: Record<string, string>) {
  const user = userEvent.setup()
  vi.mocked(getTabaraDeEditat).mockResolvedValue(camp(terms))
  renderForm(`${baza}/tabara-1/edit`)
  await waitFor(() => expect(screen.getByLabelText(/^Titlu/)).toHaveValue(TABARA.title))
  await user.click(screen.getByRole('button', { name: 'Continuă' }))
  await screen.findByDisplayValue('Cazare')
  return user
}

async function save(user: ReturnType<typeof userEvent.setup>) {
  await user.click(screen.getByRole('button', { name: 'Continuă' }))
  await screen.findByRole('heading', { name: 'Verificare' })
  await user.click(screen.getByRole('button', { name: 'Salvează' }))
}

const metadata = (call: number) => vi.mocked(saveCampOffer).mock.calls[call][6]

beforeEach(() => {
  configureCampFormMocks()
  vi.mocked(getCategoriile).mockResolvedValue([])
  vi.mocked(getPreturilePeVarsta).mockResolvedValue([
    {
      id: 'p1',
      camp_id: TABARA.id,
      age_from: 6,
      age_to: 8,
      amount: 70000,
      display_order: 0,
      created_at: '',
      components: [{ name: 'Cazare', amount: 70000 }],
    },
  ] as never)
})

test.each(PORTALE)(
  '%s salvează o tabără cu avans cu revizia citită la deschidere',
  async (baza) => {
    const user = await openCosts(baza, { cancellation: 'Se rețin 20 lei.' })
    await save(user)
    await waitFor(() => expect(saveCampOffer).toHaveBeenCalledTimes(1))
    expect(metadata(0)).toMatchObject({
      deposit_terms: { cancellation: 'Se rețin 20 lei.' },
      expected_deposit_terms_revision: 'r1',
    })
  },
)

test('condițiile golite se trimit tot cu revizia lor', async () => {
  const user = await openCosts('/club/camps', { cancellation: 'Se rețin 20 lei.' })
  fireEvent.change(screen.getByLabelText(RETRAGERE), { target: { value: '' } })
  await save(user)
  await waitFor(() => expect(saveCampOffer).toHaveBeenCalledTimes(1))
  expect(metadata(0).deposit_terms).toEqual({})
  expect(metadata(0).expected_deposit_terms_revision).toBe('r1')
})

test('la conflict păstrează textul scris, arată varianta salvată și trimite revizia nouă', async () => {
  const user = await openCosts('/club/camps', { cancellation: 'Se rețin 20 lei.' })
  fireEvent.change(screen.getByLabelText(RETRAGERE), { target: { value: 'Se rețin 50 lei.' } })
  vi.mocked(saveCampOffer).mockRejectedValueOnce(new CampDepositTermsConflictError())
  vi.mocked(getTabaraDeEditat).mockResolvedValue(camp({ cancellation: 'Se rețin 90 lei.' }, 'r2'))
  await save(user)

  expect(await screen.findByRole('alert')).toHaveTextContent(
    'Altcineva a schimbat condițiile avansului între timp. Am păstrat ce ai scris.',
  )
  expect(screen.getByText('Se rețin 90 lei.')).toBeVisible()
  expect(screen.getByLabelText(RETRAGERE)).toHaveValue('Se rețin 50 lei.')
  expect(toast.error).toHaveBeenCalledWith(
    'Condițiile avansului au fost schimbate de altcineva între timp. Am păstrat ce ai scris.',
  )

  await save(user)
  await waitFor(() => expect(saveCampOffer).toHaveBeenCalledTimes(2))
  expect(metadata(1)).toMatchObject({
    deposit_terms: { cancellation: 'Se rețin 50 lei.' },
    expected_deposit_terms_revision: 'r2',
  })
})

test('un text vechi prea lung rămâne întreg și se scurtează la salvare', async () => {
  const long = 'a'.repeat(812)
  const user = await openCosts('/club/camps', { cancellation: long, nonpayment: 'b'.repeat(900) })
  expect(screen.getByLabelText(RETRAGERE)).toHaveValue(long)
  expect(screen.getByText('Cu 212 peste limita de 600 de caractere.')).toBeInTheDocument()
  await user.click(screen.getByRole('button', { name: 'Continuă' }))
  expect(
    await screen.findByText('Scurtează textul la cel mult 600 de caractere. Acum are 812.'),
  ).toBeVisible()
  expect(screen.getByLabelText(RETRAGERE)).toBeInvalid()
  fireEvent.change(screen.getByLabelText(RETRAGERE), { target: { value: 'a'.repeat(600) } })
  expect(await screen.findByText('Mai ai 0 din 600 de caractere.')).toBeVisible()
  await user.click(screen.getByRole('button', { name: 'Continuă' }))
  await screen.findByRole('heading', { name: 'Verificare' })
})

test('fără avans, un text vechi prea lung nu blochează salvarea', async () => {
  const user = await openCosts('/club/camps', { refund: 'a'.repeat(812) })
  await user.click(screen.getByLabelText('Fără avans'))
  await save(user)
  await waitFor(() => expect(saveCampOffer).toHaveBeenCalledTimes(1))
  expect(metadata(0)).not.toHaveProperty('deposit_terms')
})

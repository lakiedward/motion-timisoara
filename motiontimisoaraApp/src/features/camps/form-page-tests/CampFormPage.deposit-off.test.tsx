import './camp-form-page-mocks'
import { screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { vi } from 'vitest'

import {
  getCategoriile,
  getPreturilePeVarsta,
  getTabaraDeEditat,
  listeazaSabloaneTabara,
  saveCampOffer,
} from '@/api/camps-admin'
import {
  PORTALE,
  TABARA,
  completeazaCategorie,
  completeazaDetalii,
  configureCampFormMocks,
  laCosturi,
  randuriCategorii,
  renderForm,
} from './camp-form-page-helpers'

vi.mock('../deposit', async (original) => ({
  ...(await original<typeof import('../deposit')>()),
  CAMP_DEPOSIT_LAUNCHED: false,
}))

beforeEach(configureCampFormMocks)

async function salveazaFaraAvans(user: ReturnType<typeof userEvent.setup>) {
  expect(screen.queryByText(/avans/i)).not.toBeInTheDocument()
  await user.click(screen.getByRole('button', { name: 'Continuă' }))
  await screen.findByRole('heading', { name: 'Verificare' })
  expect(screen.queryByText(/avans/i)).not.toBeInTheDocument()
  await user.click(screen.getByRole('button', { name: 'Salvează' }))
  await waitFor(() => expect(saveCampOffer).toHaveBeenCalledTimes(1))
  return vi.mocked(saveCampOffer).mock.calls[0][6]
}

test.each(PORTALE)('până la lansare, %s creează tabăra fără avans', async (baza) => {
  const user = userEvent.setup()
  renderForm(`${baza}/new`)
  expect(screen.queryByText(/avans/i)).not.toBeInTheDocument()
  await laCosturi(user)
  await completeazaCategorie(user, randuriCategorii()[0], '6', '8', [{ name: 'Masă', lei: '50' }])
  expect(await salveazaFaraAvans(user)).toMatchObject({ deposit_mode: 'OFF', deposit_value: 0 })
})

test.each(PORTALE)(
  'până la lansare, %s editează o tabără cu avans și o salvează fără',
  async (baza) => {
    const user = userEvent.setup()
    vi.mocked(getTabaraDeEditat).mockResolvedValue({
      ...TABARA,
      pricing_mode: 'by_age',
      allow_cash: false,
      deposit_mode: 'PERCENT',
      deposit_value: 25,
    } as never)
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
    renderForm(`${baza}/tabara-1/edit`)
    await waitFor(() => expect(screen.getByLabelText(/^Titlu/)).toHaveValue(TABARA.title))
    expect(screen.getByRole('checkbox', { name: 'Acceptă plata cash' })).not.toBeChecked()
    await user.click(screen.getByRole('button', { name: 'Continuă' }))
    await screen.findByDisplayValue('Cazare')
    expect(await salveazaFaraAvans(user)).toMatchObject({
      deposit_mode: 'OFF',
      deposit_value: 0,
      allow_cash: false,
    })
  },
)

test('până la lansare, tabăra din șablon se salvează fără avans', async () => {
  vi.mocked(listeazaSabloaneTabara).mockResolvedValue([
    {
      id: 'sablon-1',
      name: 'Vara la munte',
      description: null,
      rules: null,
      location_id: null,
      location_text: null,
      capacity: 24,
      allow_cash: true,
      currency: 'RON',
      camp_requirements: [],
      age_prices: [{ age_from: 6, age_to: 9, components: [{ name: 'Cazare', amount: 40000 }] }],
    },
  ])
  const user = userEvent.setup()
  renderForm()
  await user.click(await screen.findByRole('radio', { name: /^Vara la munte/ }))
  await completeazaDetalii(user)
  await user.click(screen.getByRole('button', { name: 'Continuă' }))
  await screen.findByDisplayValue('Cazare')
  expect(await salveazaFaraAvans(user)).toMatchObject({
    deposit_mode: 'OFF',
    deposit_value: 0,
    allow_cash: true,
  })
})

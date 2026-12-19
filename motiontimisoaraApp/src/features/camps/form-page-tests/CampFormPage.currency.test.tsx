import './camp-form-page-mocks'
import { fireEvent, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { QueryClient, onlineManager } from '@tanstack/react-query'
import { vi } from 'vitest'

import { getCursBnr } from '@/api/bnr-rate'
import {
  getCategoriile,
  getPretulAdult,
  getPreturilePeVarsta,
  getTabaraDeEditat,
  saveCampOffer,
} from '@/api/camps-admin'
import { tabaraAreInscrieri } from '@/api/coach'
import { TABARA, configureCampFormMocks, renderForm } from './camp-form-page-helpers'

const components = [{ name: 'Cazare', amount: 1000 }]
const euroCamp = { ...TABARA, currency: 'EUR', eur_ron_rate_micros: 5_000_000 }
const currencies = () => [
  screen.getByRole('radio', { name: 'Lei (RON)' }),
  screen.getByRole('radio', { name: 'Euro (EUR)' }),
]

async function openCosts(camp: object = euroCamp) {
  vi.mocked(getTabaraDeEditat).mockResolvedValue(camp as never)
  const user = userEvent.setup()
  renderForm('/club/camps/tabara-1/edit')
  await screen.findByDisplayValue('Tabără de înot')
  await user.click(screen.getByRole('button', { name: 'Continuă' }))
  await screen.findByRole('heading', { name: 'Categorii și costuri' })
  return user
}

async function save(user: ReturnType<typeof userEvent.setup>) {
  await waitFor(() => expect(screen.getByRole('button', { name: 'Continuă' })).toBeEnabled())
  await user.click(screen.getByRole('button', { name: 'Continuă' }))
  await screen.findByRole('heading', { name: 'Verificare' })
  await user.click(screen.getByRole('button', { name: 'Salvează tabăra' }))
  await waitFor(() => expect(saveCampOffer).toHaveBeenCalledOnce())
  const call = vi.mocked(saveCampOffer).mock.calls[0]
  return { offer: call[3], agePrices: call[5] }
}

beforeEach(() => {
  configureCampFormMocks()
  vi.mocked(getCategoriile).mockResolvedValue([])
  vi.mocked(getPreturilePeVarsta).mockResolvedValue([
    { age_from: 7, age_to: 9, amount: 1000, components },
  ] as never)
  vi.mocked(getPretulAdult).mockResolvedValue({ amount: 1000, components } as never)
})

test('cu înscriși, moneda și cursul rămân, iar prețul se poate schimba', async () => {
  vi.mocked(tabaraAreInscrieri).mockResolvedValue(true)
  const user = await openCosts()
  expect(await screen.findByText('Moneda rămâne cea salvată: tabăra are înscrieri.')).toBeVisible()
  expect(screen.getByText('Curs salvat pe ofertă: 5 lei/EUR')).toBeVisible()
  for (const radio of currencies()) {
    expect(radio).toBeDisabled()
    expect(radio).toHaveAccessibleDescription('Moneda rămâne cea salvată: tabăra are înscrieri.')
  }
  const amount = screen.getAllByLabelText(/Sumă \(/)[0]
  expect(amount).toBeEnabled()
  fireEvent.change(amount, { target: { value: '12' } })
  expect(await save(user)).toMatchObject({
    offer: { currency: 'EUR', eur_ron_rate_micros: 5_000_000 },
    agePrices: [{ amount: 1200 }],
  })
  expect(getCursBnr).not.toHaveBeenCalled()
})

test('fără înscriși, ia cursul BNR', async () => {
  const user = await openCosts()
  expect(await screen.findByText(/Curs BNR din 19.09.2026/)).toBeVisible()
  for (const radio of currencies()) expect(radio).toBeEnabled()
  expect((await save(user)).offer).toEqual({ currency: 'EUR', eur_ron_rate_micros: 5_073_100 })
})

test('cât verifică, salvarea păstrează cursul', async () => {
  vi.mocked(tabaraAreInscrieri).mockReturnValue(new Promise(() => {}))
  const user = await openCosts()
  for (const radio of currencies()) expect(radio).toBeDisabled()
  expect(screen.getByText('Verificăm dacă tabăra are înscrieri…')).toBeVisible()
  expect((await save(user)).offer).toEqual({ currency: 'EUR', eur_ron_rate_micros: 5_000_000 })
})

test('dacă verificarea eșuează, cursul salvat se păstrează', async () => {
  vi.mocked(tabaraAreInscrieri).mockRejectedValue(new Error('down'))
  const user = await openCosts()
  expect(await screen.findByRole('alert')).toHaveTextContent(
    'Nu am putut verifica înscrierile. Moneda rămâne blocată.',
  )
  expect((await save(user)).offer).toEqual({ currency: 'EUR', eur_ron_rate_micros: 5_000_000 })
  expect(getCursBnr).not.toHaveBeenCalled()
})

test('după Reîncearcă fără înscriși, moneda se deblochează', async () => {
  vi.mocked(tabaraAreInscrieri).mockRejectedValueOnce(new Error('down'))
  const user = await openCosts()
  await user.click(
    await screen.findByRole('button', { name: 'Reîncearcă verificarea înscrierilor' }),
  )
  expect(await screen.findByText(/Curs BNR din/)).toBeVisible()
  expect(screen.queryByText(/^Nu am putut verifica înscrierile/)).not.toBeInTheDocument()
  for (const radio of currencies()) expect(radio).toBeEnabled()
})

test('tabăra în lei cu înscriși rămâne în lei', async () => {
  vi.mocked(tabaraAreInscrieri).mockResolvedValue(true)
  const user = await openCosts(TABARA)
  expect(screen.queryByText(/Curs salvat/)).not.toBeInTheDocument()
  expect((await save(user)).offer).toEqual({ currency: 'RON', eur_ron_rate_micros: null })
})

const appClient = () =>
  new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: 30_000 } } })

test('redeschisă imediat, tabăra se încarcă și arată cursul proaspăt', async () => {
  vi.mocked(tabaraAreInscrieri).mockResolvedValue(true)
  vi.mocked(getTabaraDeEditat).mockResolvedValue(euroCamp as never)
  const client = appClient()
  const first = renderForm('/club/camps/tabara-1/edit', client)
  await screen.findByDisplayValue('Tabără de înot')
  first.unmount()
  vi.mocked(getTabaraDeEditat).mockResolvedValue({
    ...euroCamp,
    eur_ron_rate_micros: 5_300_000,
  } as never)
  const user = userEvent.setup()
  renderForm('/club/camps/tabara-1/edit', client)
  await screen.findByDisplayValue('Tabără de înot')
  await user.click(screen.getByRole('button', { name: 'Continuă' }))
  expect(await screen.findByText('Curs salvat pe ofertă: 5,3 lei/EUR')).toBeVisible()
  expect((await save(user)).offer).toEqual({ currency: 'EUR', eur_ron_rate_micros: 5_300_000 })
})

test('după pagina de participanți, tabăra tot se deschide', async () => {
  vi.mocked(getTabaraDeEditat).mockResolvedValue(euroCamp as never)
  const client = appClient()
  client.setQueryData(['tabara-de-editat', 'tabara-1'], euroCamp)
  renderForm('/club/camps/tabara-1/edit', client)
  expect(await screen.findByDisplayValue('Tabără de înot')).toBeVisible()
  expect(getTabaraDeEditat).toHaveBeenCalledOnce()
})

test('fără internet spune că nu s-a încărcat, apoi se deschide singură', async () => {
  vi.mocked(getTabaraDeEditat).mockResolvedValue(euroCamp as never)
  onlineManager.setOnline(false)
  try {
    renderForm('/club/camps/tabara-1/edit', appClient())
    expect(await screen.findByText('Nu am putut încărca tabăra.')).toBeVisible()
  } finally {
    onlineManager.setOnline(true)
  }
  expect(await screen.findByDisplayValue('Tabără de înot')).toBeVisible()
})

test('o tabără nouă nu verifică înscrierile', async () => {
  renderForm()
  await screen.findByRole('heading', { name: 'Tabără nouă' })
  expect(tabaraAreInscrieri).not.toHaveBeenCalled()
})

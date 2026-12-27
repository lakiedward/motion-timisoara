import { afterEach, expect, test, vi } from 'vitest'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { QueryClient, QueryClientProvider, useMutation } from '@tanstack/react-query'
import { MemoryRouter } from 'react-router-dom'

import CheckoutPage from './CheckoutPage'
import { getActivity, getCourse } from '@/api/public'
import { queryClient } from '@/lib/query'
import { AddChildInline } from './checkout/CheckoutFormFields'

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
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={[url]}>
        <CheckoutPage />
      </MemoryRouter>
    </QueryClientProvider>,
  )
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

afterEach(() => {
  vi.restoreAllMocks()
  queryClient.clear()
})

const save = vi.fn()

function Form() {
  const add = useMutation({ mutationFn: save })
  return (
    <AddChildInline
      pending={add.isPending}
      onAdd={(child, onSaved) => add.mutate(child, { onSuccess: onSaved })}
    />
  )
}

test('the child’s data stays in the form until it is saved', async () => {
  const user = userEvent.setup()
  save.mockRejectedValueOnce(new Error('refuzat')).mockResolvedValueOnce({})
  render(
    <QueryClientProvider client={queryClient}>
      <Form />
    </QueryClientProvider>,
  )
  await user.click(screen.getByRole('button', { name: 'Adaugă copil' }))
  await user.type(screen.getByLabelText('Nume'), 'Ana Spec')
  fireEvent.change(screen.getByLabelText('Data nașterii'), { target: { value: '2018-05-01' } })
  const press = () => user.click(screen.getByRole('button', { name: 'Salvează' }))
  const kept = async () => {
    await waitFor(() => expect(screen.getByRole('button', { name: 'Salvează' })).toBeEnabled())
    expect(screen.getByLabelText('Nume')).toHaveValue('Ana Spec')
    expect(screen.getByLabelText('Data nașterii')).toHaveValue('2018-05-01')
  }

  const connection = vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false)
  await press()
  await kept()
  expect(save).not.toHaveBeenCalled()

  connection.mockReturnValue(true)
  await press()
  await kept()
  expect(save).toHaveBeenCalledTimes(1)

  await press()
  await user.click(await screen.findByRole('button', { name: 'Adaugă copil' }))
  expect(screen.getByLabelText('Nume')).toHaveValue('')
  expect(screen.getByLabelText('Data nașterii')).toHaveValue('')
})

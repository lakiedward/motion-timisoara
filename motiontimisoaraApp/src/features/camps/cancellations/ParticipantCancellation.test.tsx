import {
  focusManager,
  onlineManager,
  QueryClient,
  QueryClientProvider,
} from '@tanstack/react-query'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { toast } from 'sonner'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'

import type { EnrollmentRow } from '@/api/account'
import { bucharestDate } from '@/lib/course-packages/package-days'
import type { Database } from '@/lib/database.types'
import { supabase } from '@/lib/supabase'
import { EnrollmentPhotoCards } from '@/features/account/enrollments/EnrollmentPhotoCards'

vi.mock('@/lib/supabase', () => ({ supabase: { rpc: vi.fn() } }))

type CancellationRow = Database['public']['Functions']['get_camp_cancellations']['Returns'][number]

const rpc = vi.mocked(supabase.rpc)

function enrollment(patch: object = {}, payment: object = {}) {
  return {
    id: 'e1',
    kind: 'CAMP',
    entity_id: 'camp',
    status: 'PENDING',
    child_id: 'c1',
    child: { id: 'c1', name: 'Ana' },
    offerTitle: 'La munte',
    offer: { schedule: { type: 'period', start: '2099-07-01', end: '2099-07-08' } },
    payments: [
      {
        id: 'p1',
        amount: 120000,
        currency: 'RON',
        status: 'PENDING',
        method: 'CASH',
        deposit_amount: 30000,
        deposit_paid_at: '2026-12-01T10:00:00Z',
        deposit_terms: { refund: 'Jumătate din avans.', depositDue: 'În 3 zile.' },
        ...payment,
      },
    ],
    ...patch,
  } as unknown as EnrollmentRow
}

const row = (patch: Partial<CancellationRow>) =>
  ({
    enrollment_id: 'e1',
    camp_id: 'camp',
    participant_name: 'Ana',
    cancelled_by: 'PARTICIPANT',
    reason: '',
    currency: 'RON',
    collected_amount: 30000,
    returned_amount: 0,
    owed_amount: 0,
    owed_refund_id: '',
    undecided_amount: 0,
    retained_amount: 0,
    retained_reason: '',
    history: [],
    ...patch,
  }) as CancellationRow

function show(e: EnrollmentRow) {
  render(
    <QueryClientProvider
      client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
    >
      <MemoryRouter>
        <EnrollmentPhotoCards enrollments={[e]} paymentId={null} setPaymentId={() => {}} />
      </MemoryRouter>
    </QueryClientProvider>,
  )
}

async function openDialog(e: EnrollmentRow) {
  show(e)
  await userEvent.click(screen.getByRole('button', { name: 'Anulează înscrierea' }))
  return screen.findByRole('alertdialog', { name: 'Anulezi înscrierea la tabără?' })
}

const confirm = (dialog: HTMLElement) =>
  within(dialog).getByRole('button', { name: 'Anulează înscrierea' })

beforeEach(() => {
  vi.clearAllMocks()
  rpc.mockResolvedValue({
    data: { changed: true, owed: 0, undecided: 30000 },
    error: null,
  } as never)
})

test('the parent sees the paid money and the accepted withdrawal conditions before cancelling', async () => {
  const dialog = await openDialog(enrollment())
  expect(await within(dialog).findByText('Jumătate din avans.')).toBeInTheDocument()
  expect(dialog).toHaveTextContent('Înscrierea lui Ana la „La munte” se anulează imediat')
  expect(dialog).toHaveTextContent('Ai plătit 300,00 lei. Banii nu se restituie automat.')
  expect(dialog).toHaveTextContent('se stabilește după condițiile acceptate la înscriere')
  expect(dialog).not.toHaveTextContent('În 3 zile.')
  expect(dialog).not.toHaveTextContent(/14 zile|5 zile/)
  expect(rpc).not.toHaveBeenCalled()
  await userEvent.click(confirm(dialog))
  await waitFor(() => expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument())
  expect(rpc).toHaveBeenCalledWith('cancel_camp_enrollment', {
    p_enrollment_id: 'e1',
    p_reason: undefined,
    p_withdrawn_by: undefined,
  })
})

test('without refund conditions nothing is presented as withheld', async () => {
  const dialog = await openDialog(enrollment({}, { deposit_terms: null }))
  expect(
    await within(dialog).findByText(/La înscriere nu a fost stabilită o sumă care se reține/),
  ).toBeInTheDocument()
})

test('a withdrawal condition alone is never contradicted', async () => {
  const dialog = await openDialog(
    enrollment({}, { deposit_terms: { cancellation: 'Avansul nu se mai restituie.' } }),
  )
  expect(dialog).toHaveTextContent('se stabilește după condițiile acceptate la înscriere')
  expect(dialog).toHaveTextContent('Avansul nu se mai restituie.')
  expect(dialog).not.toHaveTextContent('nu a fost stabilită o sumă')
})

test('cancelling stays off when the accepted conditions cannot be read', async () => {
  const dialog = await openDialog(enrollment({}, { deposit_terms: { refund: 20 } }))
  expect(within(dialog).getByRole('alert')).toHaveTextContent(
    'Nu am putut citi condițiile acceptate la înscriere.',
  )
  expect(dialog).not.toHaveTextContent('nu a fost stabilită o sumă')
  expect(confirm(dialog)).toBeDisabled()
})

test('the accepted conditions stay readable after the cancellation', async () => {
  rpc.mockResolvedValue({ data: [row({ undecided_amount: 30000 })], error: null } as never)
  show(enrollment({ status: 'CANCELLED' }))
  expect(await screen.findByText(/Restituirea este în curs de stabilire/)).toBeInTheDocument()
  await userEvent.click(screen.getByText('Condițiile acceptate la înscriere'))
  expect(screen.getByText('Jumătate din avans.')).toBeVisible()
})

test('an adult with nothing paid is told there is nothing to recover', async () => {
  const dialog = await openDialog(
    enrollment({ child: null, child_id: null, adult_profile_id: 'me' }, { deposit_paid_at: null }),
  )
  expect(dialog).toHaveTextContent('Înscrierea ta la „La munte”')
  expect(dialog).toHaveTextContent('Nu ai plătit nimic, deci nu ai nimic de recuperat.')
  const reason = within(dialog).getByRole('textbox', { name: 'Motiv (opțional)' })
  await userEvent.type(reason, 'ab')
  expect(confirm(dialog)).toBeDisabled()
  await userEvent.type(reason, 'c')
  await userEvent.click(confirm(dialog))
  expect(rpc).toHaveBeenCalledWith('cancel_camp_enrollment', {
    p_enrollment_id: 'e1',
    p_reason: 'abc',
    p_withdrawn_by: undefined,
  })
})

afterEach(() => {
  vi.restoreAllMocks()
  onlineManager.setOnline(true)
})

test('without internet the dialog says the request did not leave and reconnecting starts nothing', async () => {
  rpc.mockResolvedValue({ data: null, error: null } as never)
  const dialog = await openDialog(enrollment({}, { deposit_paid_at: null }))
  const connection = vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false)
  onlineManager.setOnline(false)
  await userEvent.click(confirm(dialog))
  expect(await within(dialog).findByRole('alert')).toHaveTextContent(
    'Nu ai internet, deci cererea nu a plecat acum. Conectează-te și încearcă din nou.',
  )
  expect(within(dialog).getByRole('alert').parentElement).toBe(dialog)
  expect(confirm(dialog)).toBeEnabled()
  connection.mockReturnValue(true)
  onlineManager.setOnline(true)
  await userEvent.click(within(dialog).getByRole('button', { name: 'Păstrează înscrierea' }))
  expect(rpc.mock.calls.filter(([name]) => name === 'cancel_camp_enrollment')).toEqual([])
})

test('a cancellation pressed offline answers at once and never starts by itself', async () => {
  rpc.mockResolvedValue({ data: null, error: { code: '', message: 'Failed to fetch' } } as never)
  const told = vi.spyOn(toast, 'error')
  const dialog = await openDialog(enrollment({}, { deposit_paid_at: null }))
  onlineManager.setOnline(false)
  await userEvent.click(confirm(dialog))
  const unconfirmed =
    'Nu am putut verifica dacă înscrierea a fost anulată. Reîncarcă pagina și verifică înainte să încerci din nou.'
  expect(await within(dialog).findByRole('alert')).toHaveTextContent(unconfirmed)
  expect(told).toHaveBeenCalledExactlyOnceWith(unconfirmed)
  expect(within(dialog).getByRole('button', { name: 'Păstrează înscrierea' })).toBeEnabled()
  const sent = () => rpc.mock.calls.filter(([name]) => name === 'cancel_camp_enrollment').length
  expect(sent()).toBe(1)
  onlineManager.setOnline(true)
  await userEvent.click(within(dialog).getByRole('button', { name: 'Păstrează înscrierea' }))
  expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument()
  expect(sent()).toBe(1)
})

test('a server refusal is shown in the dialog, with the parent’s rights', async () => {
  const message = 'Înscrierea nu se mai poate anula după începerea taberei.'
  rpc.mockResolvedValue({ data: null, error: { code: '22023', message } } as never)
  const dialog = await openDialog(enrollment({}, { deposit_paid_at: null }))
  await userEvent.click(confirm(dialog))
  const alert = await within(dialog).findByRole('alert')
  expect(alert).toHaveTextContent(message)
  expect(alert.parentElement).toBe(dialog)
  expect(alert).toHaveTextContent('Drepturile tale prevăzute de lege rămân valabile.')
})

test.each([
  [enrollment({ kind: 'COURSE' })],
  [enrollment({}, { deposit_amount: 0 })],
  [enrollment({ status: 'CANCELLED' }, { deposit_paid_at: null })],
  [enrollment({ offer: { schedule: { type: 'period', start: '2020-07-01', end: '2020-07-08' } } })],
  [
    enrollment({
      offer: { schedule: { type: 'period', start: bucharestDate(), end: '2099-07-08' } },
    }),
  ],
])('cancelling is offered only for a current camp enrollment with a deposit', (e) => {
  show(e)
  expect(screen.queryByRole('button', { name: 'Anulează înscrierea' })).not.toBeInTheDocument()
})

test.each([
  [
    row({ undecided_amount: 30000 }),
    'Ai plătit 300,00 lei. Restituirea este în curs de stabilire.',
  ],
  [
    row({ cancelled_by: 'ORGANIZER', reason: 'Prea puțini', owed_amount: 30000 }),
    'De restituit: 300,00 lei din 300,00 lei.',
  ],
  [
    row({
      returned_amount: 10000,
      retained_amount: 20000,
      retained_reason: 'Transport plătit',
      history: [
        { event: 'refund', at: '2026-12-10T09:00:00Z', status: 'succeeded' },
        { event: 'refund_confirmed', at: '2026-12-12T09:00:00Z', status: 'succeeded' },
      ] as CancellationRow['history'],
    }),
    'Restituit: 100,00 lei, la 12 decembrie 2026.',
  ],
])('a cancelled enrollment shows where the money is', async (cancellation, text) => {
  rpc.mockResolvedValue({ data: [cancellation], error: null } as never)
  show(enrollment({ status: 'CANCELLED' }))
  expect(await screen.findByText(text)).toBeInTheDocument()
  expect(screen.queryByText(/Rest după avans/)).not.toBeInTheDocument()
  if (cancellation.reason) expect(screen.getByText('Motiv: Prea puțini')).toBeInTheDocument()
  if (cancellation.retained_amount) {
    expect(
      screen.getByText('Reținut de organizator: 200,00 lei. Motiv: Transport plătit'),
    ).toBeInTheDocument()
    expect(screen.getByRole('link', { name: /pagina de contact/ })).toHaveAttribute(
      'href',
      '/contact',
    )
  }
})

test('an open page picks up a confirmed refund when the parent returns to it', async () => {
  rpc
    .mockResolvedValueOnce({ data: [row({ owed_amount: 30000 })], error: null } as never)
    .mockResolvedValue({ data: [row({ returned_amount: 30000 })], error: null } as never)
  show(enrollment({ status: 'CANCELLED' }))
  expect(await screen.findByText(/De restituit/)).toBeInTheDocument()
  focusManager.setFocused(false)
  focusManager.setFocused(true)
  expect(await screen.findByText(/^Restituit: 300,00 lei/)).toBeInTheDocument()
  expect(screen.queryByText(/De restituit/)).not.toBeInTheDocument()
  focusManager.setFocused(undefined)
})

test('a failed refund read keeps the paid amount and can be retried', async () => {
  rpc
    .mockResolvedValueOnce({ data: null, error: { code: '500' } } as never)
    .mockResolvedValue({ data: [row({ owed_amount: 30000 })], error: null } as never)
  show(enrollment({ status: 'CANCELLED' }))
  expect(await screen.findByRole('alert')).toHaveTextContent('Ai plătit 300,00 lei.')
  await userEvent.click(screen.getByRole('button', { name: 'Reîncearcă' }))
  expect(await screen.findByText(/De restituit/)).toBeInTheDocument()
})

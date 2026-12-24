import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeAll, expect, it, vi } from 'vitest'
import { OfferChat } from './OfferChat'
import type { OfferChatState } from './useOfferChat'
import { imageFile } from '@/test/image-files'
import { MotiStateContext, type MotiState } from '../moti-context'
import { MotiPanel } from '../MotiPanel'

const launch = vi.hoisted(() => ({ model: false }))
vi.mock('../moti-context', async (original) => ({
  ...(await original<typeof import('../moti-context')>()),
  get MOTI_MODEL_LAUNCHED() {
    return launch.model
  },
}))
afterEach(() => {
  launch.model = false
})

afterEach(() => {
  vi.unstubAllEnvs()
})

beforeAll(() => {
  URL.createObjectURL = vi.fn(() => 'blob:mock-cover')
  URL.revokeObjectURL = vi.fn()
})

function panel(role = 'CLUB') {
  const actions = {
    send: vi.fn(),
    confirm: vi.fn(),
    cancel: vi.fn(),
    attach: vi.fn(),
    visitPath: vi.fn(),
    setOpen: vi.fn(),
  }
  function view(props: Record<string, unknown>) {
    const value = {
      open: true,
      ...actions,
      context: { role, platform: 'web' },
      offer: { ...actions, turns: [], ...props },
    } as unknown as MotiState
    return (
      <MemoryRouter>
        <MotiStateContext.Provider value={value}>
          <MotiPanel />
        </MotiStateContext.Provider>
      </MemoryRouter>
    )
  }
  const { rerender } = render(view({}))
  return { ...actions, update: (props: Record<string, unknown>) => rerender(view(props)) }
}

const button = (name: string) => screen.getByRole('button', { name })
const input = () => screen.getByRole('textbox')
const type = (value: string) => fireEvent.change(input(), { target: { value } })
const first = { id: 1, message: 'Curs de înot', reply: null, text: 'Câte locuri?' }
const turns = [
  first,
  { id: 2, message: '25 locuri', reply: null, text: 'Înot, 25 locuri. Ciornă inactivă.' },
]

function expectNoActionButtons() {
  for (const name of [
    'Creează',
    'Creează și publică',
    'Anulează',
    'Alege o poză',
    'Schimbă poza',
  ]) {
    expect(screen.queryByRole('button', { name })).toBeNull()
    expect(screen.queryByText(name, { selector: 'label' })).toBeNull()
  }
}

it.each(['COACH', 'CLUB'])('un singur câmp și ajutor în conversație pentru %s', (role) => {
  const p = panel(role)
  expect(screen.getByRole('dialog', { name: 'Moti' })).toBeVisible()
  expect(screen.queryByText(/Sugestii|Creează o ofertă/)).toBeNull()
  expect(screen.queryByLabelText('Poza ofertei')).toBeNull()
  expectNoActionButtons()
  expect(button('Trimite')).toBeDisabled()
  expect(input()).toHaveAccessibleDescription(/Nu scrie date personale/)
  type('Cum adaug o activitate?')
  fireEvent.click(button('Trimite'))
  expect(p.send).toHaveBeenCalledWith('Cum adaug o activitate?')
  expect(input()).toHaveValue('')
  p.update({
    turns: [
      {
        ...first,
        message: 'Cum adaug o activitate?',
        text: undefined,
        answer: { kind: 'notice', text: 'Deschide Activități.' },
      },
    ],
  })
  expect(screen.getByRole('log')).toHaveTextContent('Deschide Activități.')
  expectNoActionButtons()
  fireEvent.click(button('Închide'))
  expect(p.setOpen).toHaveBeenCalledWith(false)
})

it('ascunde mesajul oprit, limitează textul și permite anularea doar în scris', () => {
  const p = panel()
  p.update({
    turns: [
      { ...first, message: '0722123456', reply: { status: 'stopped' }, text: 'Mesaj oprit.' },
    ],
    canCancel: true,
  })
  expect(screen.getByRole('log')).not.toHaveTextContent('0722123456')
  expectNoActionButtons()
  type('a'.repeat(2001))
  expect(screen.getByRole('alert')).toHaveTextContent('2000')
  expect(button('Trimite')).toBeDisabled()
  type('Anulează')
  fireEvent.click(button('Trimite'))
  expect(p.send).toHaveBeenCalledWith('Anulează')
  expect(input()).toHaveValue('')
})

it('nu afișează butoane de creare sau anulare deasupra câmpului', () => {
  const p = panel()
  p.update({ turns, canConfirm: true, canCancel: true })
  expectNoActionButtons()
  type('26 locuri')
  fireEvent.click(button('Trimite'))
  expect(p.send).toHaveBeenCalledWith('26 locuri')
  expect(p.confirm).not.toHaveBeenCalled()
  p.update({ turns, pending: true, canConfirm: true, canCancel: true })
  expectNoActionButtons()
  expect(button('Trimite')).toBeDisabled()
})

it('la rezultat incert permite doar reluarea, apoi deschide oferta', () => {
  const p = panel()
  const file = imageFile('mare.jpg')
  p.update({
    turns,
    uncertain: true,
    canConfirm: true,
    canCancel: true,
    wantsPhoto: true,
    photo: file,
  })
  expect(input()).toBeDisabled()
  expectNoActionButtons()
  expect(screen.queryByLabelText('Poza ofertei')).toBeNull()
  expect(screen.queryByRole('button', { name: 'Elimină poza' })).toBeNull()
  fireEvent.click(button('Reîncearcă aceeași cerere'))
  fireEvent.click(button('Reîncearcă aceeași cerere'))
  expect(p.confirm).toHaveBeenCalledOnce()
  const path = '/club/cursuri/123'
  p.update({ turns: [...turns, { id: 3, text: 'Am creat ciorna.', path }] })
  expect(screen.queryByRole('button', { name: 'Reîncearcă aceeași cerere' })).toBeNull()
  fireEvent.click(screen.getByRole('link', { name: 'Deschide oferta' }))
  expect(p.visitPath).toHaveBeenCalledWith(path)
})

it('tabără: alege poza în bara de jos, validează și afișează nota o singură dată', async () => {
  const p = panel()
  const askPhoto = {
    ...first,
    message: 'Tabără Delfinii',
    text: 'Adaugă poza de copertă pentru tabără.',
  }
  p.update({ turns: [askPhoto], wantsPhoto: true, canCancel: true })
  expectNoActionButtons()
  const log = screen.getByRole('log')
  const composer = input().closest('form')!
  expect(within(log).queryByLabelText('Poza ofertei')).toBeNull()
  expect(within(log).getAllByText(/peste 25 h/)).toHaveLength(1)
  const photo = within(composer).getByLabelText('Poza ofertei')
  fireEvent.change(photo, {
    target: { files: [new File(['fake'], 'x.jpg', { type: 'image/jpeg' })] },
  })
  const alert = await within(composer).findByRole('alert')
  expect(alert).toHaveTextContent('Fișierul nu e o poză. Alege o poză JPG, PNG sau WebP.')
  expect(alert.textContent?.match(/JPG, PNG sau WebP/g)).toHaveLength(1)
  expect(p.attach).not.toHaveBeenCalled()
  const file = imageFile('mare.jpg')
  fireEvent.change(photo, { target: { files: [file] } })
  await waitFor(() => expect(p.attach).toHaveBeenCalledWith(file))
  expect(within(composer).queryByRole('alert')).toBeNull()
  p.update({
    turns: [
      askPhoto,
      {
        id: 2,
        message: 'Am scos coperta.',
        reply: null,
        text: 'Adaugă poza de copertă pentru tabără.',
      },
    ],
    wantsPhoto: true,
    photo: file,
    canConfirm: true,
    canCancel: true,
  })
  expectNoActionButtons()
  expect(within(log).getAllByText(/peste 25 h/)).toHaveLength(1)
  expect(within(composer).getByAltText('Poza aleasă')).toBeVisible()
  fireEvent.click(within(composer).getByRole('button', { name: 'Elimină poza' }))
  expect(p.attach).toHaveBeenLastCalledWith(null)
  p.update({ turns: [askPhoto], wantsPhoto: true, photo: file, pending: true, canConfirm: true })
  expect(screen.queryByAltText('Poza aleasă')).toBeNull()
  expect(screen.queryByRole('button', { name: 'Elimină poza' })).toBeNull()
  expect(screen.queryByLabelText('Poza ofertei')).toBeNull()
})

it('nu dublează nota de copertă dacă mesajul din conversație o include deja', () => {
  const p = panel()
  p.update({
    turns: [
      {
        ...first,
        message: 'Tabără Delfinii',
        text: 'Adaugă poza. Coperta va fi publică și se șterge după 25 de ore dacă rămâne nefolosită.',
      },
    ],
    wantsPhoto: true,
  })
  expect(within(screen.getByRole('log')).getAllByText(/25 de ore/)).toHaveLength(1)
})

function conversation(wide = true, overrides = {}) {
  const confirm = vi.fn()
  const send = vi.fn()
  const state = {
    turns: [{ id: 1, text: 'Înot joi la 17' }],
    canConfirm: true,
    canCancel: true,
    confirm,
    send,
    ...overrides,
  }
  render(
    <OfferChat wide={wide} offer={state as unknown as OfferChatState} moti={{} as MotiState} />,
  )
  return { confirm, send, field: screen.getByRole('textbox') }
}

it('Enter trimite doar corecția și nu există buton de creare', () => {
  const { field, confirm, send } = conversation()
  expectNoActionButtons()
  fireEvent.change(field, { target: { value: 'mai bine vineri' } })
  fireEvent.keyDown(field, { key: 'Enter' })
  expect(send).toHaveBeenCalledExactlyOnceWith('mai bine vineri')
  expect(confirm).not.toHaveBeenCalled()
})

it.each([false, true])('multiline and repeated keydown do not submit, wide=%s', (wide) => {
  const { field, send } = conversation(wide, { turns: [], canConfirm: false, canCancel: false })
  fireEvent.change(field, { target: { value: 'Creează' } })
  fireEvent.keyDown(field, { key: 'Enter', shiftKey: wide })
  fireEvent.keyDown(field, { key: 'Enter', repeat: true })
  expect(send).not.toHaveBeenCalled()
})

it('afișează textul automat fără AI în modul de ajutor (non-unificat)', () => {
  vi.stubEnv('VITE_MOTI_AI', '0')
  render(
    <MemoryRouter>
      <MotiStateContext.Provider
        value={
          {
            open: true,
            setOpen: vi.fn(),
            ask: vi.fn(),
            pick: vi.fn(),
            browse: vi.fn(),
            go: vi.fn(),
            visitPath: vi.fn(),
            exchanges: [],
            offer: null,
            context: { role: 'CLUB', platform: 'native', screen: 'dashboard' },
          } as unknown as MotiState
        }
      >
        <MotiPanel />
      </MotiStateContext.Provider>
    </MemoryRouter>,
  )
  const notice = document.getElementById('moti-privacy')
  expect(notice).toHaveTextContent(
    'Moti e un asistent automat și poate greși. Nu scrie date personale.',
  )
  expect(notice).not.toHaveTextContent('GPT-6 Luna')
  expect(screen.getByRole('link', { name: 'Detalii' })).toHaveAttribute(
    'href',
    '/confidentialitate#furnizori-si-control',
  )
})

it('afișează notificarea AI Act (OpenAI) în modul non-unificat când VITE_MOTI_AI=1', () => {
  launch.model = true
  vi.stubEnv('VITE_MOTI_AI', '1')
  render(
    <MemoryRouter>
      <MotiStateContext.Provider
        value={
          {
            open: true,
            setOpen: vi.fn(),
            ask: vi.fn(),
            pick: vi.fn(),
            browse: vi.fn(),
            go: vi.fn(),
            visitPath: vi.fn(),
            exchanges: [],
            offer: null,
            context: { role: 'CLUB', platform: 'native', screen: 'dashboard' },
          } as unknown as MotiState
        }
      >
        <MotiPanel />
      </MotiStateContext.Provider>
    </MemoryRouter>,
  )
  const notice = document.getElementById('moti-privacy')
  expect(notice).toHaveTextContent(
    'Moti e un asistent AI (OpenAI) și poate greși. Nu scrie date personale.',
  )
  expect(notice).not.toHaveTextContent('GPT-6 Luna')
})

it('afișează nota GPT-6 Luna doar înainte de primul mesaj când AI e activ', () => {
  launch.model = true
  vi.stubEnv('VITE_MOTI_AI', '1')
  const active = panel()
  const notice = document.getElementById('moti-privacy')
  expect(notice).toHaveTextContent(
    'Moti e un asistent AI (OpenAI) și poate greși. Nu scrie date personale.',
  )
  expect(notice).toHaveTextContent(
    'Mesajul poate ajunge la OpenAI (GPT-6 Luna) după filtrare automată, care poate scăpa unele date. Nu scrie nume de copii sau părinți, telefoane, adrese ori date de sănătate.',
  )
  expect(screen.getByRole('link', { name: 'Detalii' })).toHaveAttribute(
    'href',
    '/confidentialitate#furnizori-si-control',
  )
  active.update({ turns })
  expect(document.getElementById('moti-privacy')).toHaveTextContent(
    'Moti e un asistent AI (OpenAI) și poate greși. Nu scrie date personale.',
  )
  expect(document.getElementById('moti-privacy')).not.toHaveTextContent('GPT-6 Luna')
})

it('cât modelul e oprit afișează doar nota scurtă, chiar dacă VITE_MOTI_AI=1', () => {
  vi.stubEnv('VITE_MOTI_AI', '1')
  const active = panel()
  const notice = document.getElementById('moti-privacy')!
  expect(notice.querySelector('p')!.textContent).toBe(
    'Moti e un asistent automat și poate greși. Nu scrie date personale.',
  )
  active.update({ turns })
  expect(document.getElementById('moti-privacy')!.querySelector('p')!.textContent).toBe(
    'Moti e un asistent automat și poate greși. Nu scrie date personale.',
  )
})

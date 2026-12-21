import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { expect, it, vi } from 'vitest'
import { OfferChat } from './OfferChat'
import type { OfferChatState } from './useOfferChat'
import { imageFile } from '@/test/image-files'
import { MotiStateContext, type MotiState } from '../moti-context'
import { MotiPanel } from '../MotiPanel'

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

it.each(['COACH', 'CLUB'])('un singur câmp și ajutor în conversație pentru %s', (role) => {
  const p = panel(role)
  expect(screen.getByRole('dialog', { name: 'Moti' })).toBeVisible()
  expect(screen.queryByText(/Sugestii|Creează o ofertă/)).toBeNull()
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
  expect(screen.queryByText('Creează')).toBeNull()
  fireEvent.click(button('Închide'))
  expect(p.setOpen).toHaveBeenCalledWith(false)
})
it('ascunde mesajul oprit, limitează textul și permite anularea', () => {
  const p = panel()
  p.update({
    turns: [
      { ...first, message: '0722123456', reply: { status: 'stopped' }, text: 'Mesaj oprit.' },
    ],
    canCancel: true,
  })
  expect(screen.getByRole('log')).not.toHaveTextContent('0722123456')
  type('a'.repeat(2001))
  expect(screen.getByRole('alert')).toHaveTextContent('2000')
  expect(button('Trimite')).toBeDisabled()
  fireEvent.click(button('Anulează'))
  expect(p.cancel).toHaveBeenCalledOnce()
  expect(input()).toHaveValue('')
})
it('blochează rezumatul vechi la corecție și confirmă o singură dată', () => {
  const p = panel()
  p.update({ turns: [first], canCancel: true })
  expect(screen.queryByText('Creează')).toBeNull()
  p.update({ turns, canConfirm: true })
  type('26 locuri')
  expect(button('Creează')).toBeDisabled()
  fireEvent.click(button('Trimite'))
  p.update({ turns, pending: true, canConfirm: true })
  expect(screen.queryByText('Creează')).toBeNull()
  expect(button('Trimite')).toBeDisabled()
  p.update({
    turns: [...turns, { id: 3, message: '26 locuri', text: 'Înot, 26 locuri.' }],
    canConfirm: true,
  })
  fireEvent.click(button('Creează'))
  fireEvent.click(button('Creează'))
  expect(p.confirm).toHaveBeenCalledOnce()
})
it('la rezultat incert permite doar reluarea, apoi deschide oferta', () => {
  const p = panel()
  p.update({ turns, uncertain: true, canConfirm: true, canCancel: true })
  expect(input()).toBeDisabled()
  expect(screen.queryByText('Anulează')).toBeNull()
  fireEvent.click(button('Reîncearcă aceeași cerere'))
  expect(p.confirm).toHaveBeenCalledOnce()
  const path = '/club/cursuri/123'
  p.update({ turns: [...turns, { id: 3, text: 'Am creat ciorna.', path }] })
  fireEvent.click(screen.getByRole('link', { name: 'Deschide oferta' }))
  expect(p.visitPath).toHaveBeenCalledWith(path)
  expect(screen.queryByText('Creează')).toBeNull()
})
it('tabără: respinge o poză falsă și acceptă un JPEG', async () => {
  const p = panel()
  p.update({
    turns: [{ ...first, message: 'Tabără Delfinii', text: 'Adaugă poza.' }],
    wantsPhoto: true,
  })
  const photo = screen.getByLabelText('Poza ofertei')
  fireEvent.change(photo, {
    target: { files: [new File(['fake'], 'x.jpg', { type: 'image/jpeg' })] },
  })
  expect(await screen.findByRole('alert')).toHaveTextContent('JPG')
  expect(p.attach).toHaveBeenCalledWith(null)
  const file = imageFile('mare.jpg')
  fireEvent.change(photo, { target: { files: [file] } })
  await waitFor(() => expect(p.attach).toHaveBeenCalledWith(file))
  expect(screen.queryByRole('alert')).toBeNull()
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

it('unsent correction blocks the old confirmation and Enter sends only the edit', () => {
  const { field, confirm, send } = conversation()
  fireEvent.change(field, { target: { value: 'mai bine vineri' } })
  const create = screen.getByRole('button', { name: 'Creează' })
  expect(create).toBeDisabled()
  fireEvent.click(create)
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

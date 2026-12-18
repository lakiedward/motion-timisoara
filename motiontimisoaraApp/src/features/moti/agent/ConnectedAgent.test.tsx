import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { expect, test } from 'vitest'
import { ConnectedAgent } from './ConnectedAgent'
import type { Connection } from './local'
const click = (s: string) => fireEvent.click(screen.getByText(s))
async function send(message: string) {
  fireEvent.change(screen.getByLabelText('Mesaj pentru Moti'), { target: { value: message } })
  click('Trimite')
  await waitFor(() => expect(screen.getByLabelText('Mesaj pentru Moti')).toHaveValue(''))
}
function fixture() {
  const events: string[] = []
  const ids: string[] = []
  const id = crypto.randomUUID()
  const token = crypto.randomUUID()
  let count = 0
  const ok = (data: unknown) => Response.json({ ok: true, data })
  const connection: Connection = {
    accountId: crypto.randomUUID(),
    userId: crypto.randomUUID(),
    role: 'COACH',
    selectFile: async () => {
      throw Error()
    },
    handler: async (req) => {
      const { action, message, draft, confirmationId } = await req.json()
      events.push(action)
      if (action === 'plan') {
        if (message.includes('balta')) return ok({ reply: 'Am anulat.', cancelled: true })
        if (message.includes('luni'))
          return ok({ reply: 'Care dintre cele două?', needsInput: true })
        return ok({
          reply: 'Verifică.',
          draft: { tool: 'save_course', args: { intent: 'update', id, name: 'Înot' } },
        })
      }
      if (action === 'prepare')
        return ok({
          draft,
          confirmationId: token,
          version: '1',
          summary: 'Redenumește cursul',
          effects: ['Se schimbă numele.'],
          expiresAt: new Date(Date.now() + 60000).toISOString(),
        })
      ids.push(confirmationId)
      if (action === 'cancel') return ok({})
      count++
      if (count === 1) throw Error('response lost')
      return ok({ status: count === 2 ? 'partial' : 'succeeded', result: { id, name: 'Înot' } })
    },
  }
  return { connection, events, ids, token }
}
test('cancels the old confirmation before forwarding free text and blocks ambiguity', async () => {
  const f = fixture()
  render(<ConnectedAgent connection={f.connection} />)
  await send('pune-i numele Înot')
  click('Verifică oferta')
  await screen.findByText('Confirm salvarea')
  await send('las-o balta, nu publica nimic')
  expect(f.events).toEqual(['plan', 'prepare', 'cancel', 'plan'])
  expect(f.ids).toEqual([f.token])
  await send('șterge-o pe cea de luni')
  expect(screen.queryByText('Verifică oferta')).toBeNull()
  expect(screen.queryByText('Confirm salvarea')).toBeNull()
})
test('keeps the original confirmation across lost response and partial readback', async () => {
  const f = fixture()
  render(<ConnectedAgent connection={f.connection} />)
  await send('schimba numele in Înot')
  click('Verifică oferta')
  fireEvent.click(await screen.findByText('Confirm salvarea'))
  await screen.findByRole('alert')
  click('Reia verificarea')
  await screen.findByText('Salvarea așteaptă verificarea.')
  click('Reia verificarea')
  await screen.findByText('Ofertă recitită după salvare.')
  expect(f.ids).toEqual([f.token, f.token, f.token])
  expect(f.events.filter((a) => a === 'prepare')).toHaveLength(1)
})
test('activity patch sends only requested changes and verifies all of them after a mismatch', async () => {
  const f = fixture()
  const id = crypto.randomUUID()
  const args = {
    intent: 'update',
    id,
    activityDate: '2027-03-16',
    startTime: '18:00',
    endTime: '19:30',
    price: 6500,
    capacity: 12,
    locationId: crypto.randomUUID(),
  }
  let first = true
  const requests: unknown[] = []
  const connection = {
    ...f.connection,
    handler: async (req: Request) => {
      const body = await req.clone().json()
      if (body.action === 'plan')
        return Response.json({
          ok: true,
          data: { draft: { tool: 'save_activity', args }, reply: 'Verifică.' },
        })
      if (body.action === 'prepare') requests.push(body.draft.args)
      if (body.action === 'confirm') {
        const price = first ? 4000 : 6500
        first = false
        return Response.json({
          ok: true,
          data: { status: 'succeeded', result: { ...args, name: 'Înot', price } },
        })
      }
      return f.connection.handler(req)
    },
  }
  render(<ConnectedAgent connection={connection} />)
  await send('mut-o marți la șase, o oră și jumătate, 12 locuri și 65 lei la bazin')
  click('Verifică oferta')
  fireEvent.click(await screen.findByText('Confirm salvarea'))
  await screen.findByRole('alert')
  expect(screen.queryByText('Ofertă recitită după salvare.')).toBeNull()
  click('Reia verificarea')
  await screen.findByText('Ofertă recitită după salvare.')
  expect(requests).toEqual([args])
  expect(screen.getByText(/65,00 lei/)).toBeTruthy()
})
test('same user switches profiles without inheriting the draft or forgotten location', async () => {
  const userId = crypto.randomUUID()
  const locations = new Map<string, string>()
  function profile(role: string) {
    const accountId = crypto.randomUUID()
    const location = { id: crypto.randomUUID(), name: role === 'COACH' ? 'Sala Verde' : 'Bazin' }
    const c: Connection = {
      userId,
      accountId,
      role,
      storage: { location, list: async () => [] },
      selectFile: async () => {
        throw Error()
      },
      handler: async (req) => {
        const { action, draft, locationId } = await req.json()
        const ok = (data: unknown) => Response.json({ ok: true, data })
        if (action === 'usage')
          return ok({
            month: '2026-12',
            usedBani: 0,
            budgetBani: 100,
            reservedBani: 0,
            billableBani: 0,
            warning: false,
            blocked: false,
          })
        if (action === 'plan') {
          expect(draft).toBeUndefined()
          return ok({
            reply: 'Verifică.',
            draft: {
              tool: 'save_camp',
              args: {
                intent: 'create',
                title: 'Tabără ' + role,
                locationId: locations.get(accountId),
              },
            },
          })
        }
        if (action === 'memory.set') locations.set(accountId, locationId)
        if (action === 'memory.delete') locations.delete(accountId)
        return ok({ locationId: locations.get(accountId) ?? null })
      },
    }
    return <ConnectedAgent connection={c} />
  }
  const coach = profile('COACH'),
    club = profile('CLUB')
  const { rerender } = render(coach)
  await screen.findByText(/Niciuna/)
  click('Memorează Sala Verde')
  await screen.findByText('Uită locația')
  await send('Vreau o tabără')
  expect(screen.getByText(/Tabără COACH/)).toBeVisible()
  rerender(club)
  await screen.findByText(/Niciuna/)
  expect(screen.queryByText(/Tabără COACH/)).toBeNull()
  click('Memorează Bazin')
  await screen.findByText('Uită locația')
  await send('Vreau o tabără')
  rerender(coach)
  await screen.findByText(/preferată · Sala Verde/)
  expect(screen.queryByText(/Tabără CLUB/)).toBeNull()
  click('Uită locația')
  await screen.findByText(/Niciuna/)
  rerender(club)
  await screen.findByText(/preferată · Bazin/)
  rerender(coach)
  await screen.findByText(/Niciuna/)
})
test.each(['CLUB', 'COACH'])(
  'voluntary switch from %s protects the proposal and cancels only on discard',
  async (role) => {
    const f = fixture()
    f.connection.role = role
    const target = role === 'COACH' ? 'CLUB' : 'COACH'
    const changes: string[] = []
    const change = (value: string) =>
      fireEvent.change(screen.getByLabelText('Profil fictiv'), { target: { value } })
    const { rerender } = render(
      <ConnectedAgent connection={f.connection} onProfileChange={(next) => changes.push(next)} />,
    )
    change(target)
    expect(changes).toEqual([target])
    expect(screen.queryByRole('alertdialog')).toBeNull()
    await send('pune-i numele Înot')
    click('Verifică oferta')
    await screen.findByText('Confirm salvarea')
    fireEvent.change(screen.getByLabelText('Mesaj pentru Moti'), { target: { value: 'mai bine' } })
    change(target)
    click('Rămân')
    expect(screen.getByLabelText('Profil fictiv')).toHaveValue(role)
    expect(screen.getByLabelText('Mesaj pentru Moti')).toHaveValue('mai bine')
    expect(screen.getByText('Confirm salvarea')).toBeDisabled()
    expect(f.events).toEqual(['plan', 'prepare'])
    change(target)
    click('Renunț')
    await waitFor(() => expect(changes).toEqual([target, target]))
    expect(f.events).toEqual(['plan', 'prepare', 'cancel'])
    expect(f.ids).toEqual([f.token])
    rerender(
      <ConnectedAgent
        connection={{ ...fixture().connection, role: target }}
        onProfileChange={() => {}}
      />,
    )
    expect(screen.queryByText('Confirm salvarea')).toBeNull()
    expect(screen.getByLabelText('Mesaj pentru Moti')).toHaveValue('')
    change(role)
    rerender(<ConnectedAgent connection={{ ...f.connection, role: 'ADMIN' }} />)
    expect(screen.queryByLabelText('Profil fictiv')).toBeNull()
    expect(screen.queryByRole('alertdialog')).toBeNull()
  },
)

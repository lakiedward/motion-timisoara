import { spawn } from 'node:child_process'
import { createInterface } from 'node:readline'

import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { test, expect } from 'vitest'
import { ConnectedAgent } from '@/features/moti/agent/ConnectedAgent'
import type { Connection } from '@/features/moti/agent/local'
const click = async (label: string | RegExp) =>
  fireEvent.click(await screen.findByText(label, {}, { timeout: 8000 }))
test.each(['CLUB', 'COACH'])('isolated DB %s', async (role) => {
  const container = process.env.MOTI_CONTAINER!
  if (!/^motion-agent-[a-f0-9]{32}$/.test(container)) throw Error('Missing isolated database')
  const child = spawn(
    process.env.MOTI_DENO!,
    [
      'run',
      '--cached-only',
      '--no-lock',
      '--node-modules-dir=none',
      '--allow-run=docker',
      process.env.MOTI_DRIVER!,
      container,
      role,
    ],
    { stdio: ['pipe', 'pipe', 'inherit'] },
  )
  const lines = createInterface({ input: child.stdout })[Symbol.asyncIterator]()
  async function next() {
    const line = await lines.next()
    if (line.done) throw Error('Driver stopped')
    return JSON.parse(line.value)
  }
  try {
    const { userId, prompt, locationId } = await next()
    let queue = Promise.resolve()
    function call(action: string, body: unknown = {}) {
      const task = queue.then(() => {
        child.stdin.write(JSON.stringify({ action, body }) + '\n')
        return next()
      })
      queue = task.then(() => {})
      return task
    }
    async function request(action: string, body: unknown) {
      const { status, data } = await call(action, body)
      if (status !== 200) console.error(action, status, data)
      return Response.json(data, { status })
    }
    const connection: Connection = {
      accountId: userId,
      userId,
      role,
      handler: async (req) => request('handle', await req.json()),
      storage: {
        location: { id: locationId, name: role === 'CLUB' ? 'Club pool' : 'Test' },
        list: () => call('read'),
      },
      selectFile: async (form) => {
        const file = form.get('file') as File
        const bytes = await new Promise<number[]>((resolve, reject) => {
          const reader = new FileReader()
          reader.onload = () => resolve([...new Uint8Array(reader.result as ArrayBuffer)])
          reader.onerror = reject
          reader.readAsArrayBuffer(file)
        })
        return request('select', {
          ...Object.fromEntries(form),
          file: { bytes, type: file.type, name: file.name },
        })
      },
    }
    const first = render(<ConnectedAgent connection={connection} />)
    await waitFor(() => expect(screen.getByText(/^Memorează/)).toBeEnabled(), { timeout: 8000 })
    await click(/^Memorează/)
    await screen.findByText('Uită locația', {}, { timeout: 8000 })
    first.unmount()
    const second = render(<ConnectedAgent connection={connection} />)
    await screen.findByText('Uită locația', {}, { timeout: 8000 })
    const before = screen.getByText(/^Consum/).textContent
    fireEvent.change(screen.getByLabelText('Mesaj pentru Moti'), { target: { value: prompt } })
    await click('Trimite')
    await screen.findByText(/^2\. /, { selector: 'button' }, { timeout: 8000 })
    expect(screen.queryByText('Verifică oferta')).toBeNull()
    expect(screen.getByText(/^Consum/).textContent).not.toEqual(before)
    await click(/^2\. /)
    expect(screen.queryByText(/^1\. /, { selector: 'button' })).toBeNull()
    fireEvent.change(screen.getByLabelText(/Copertă/), {
      target: {
        files: [new File([new Uint8Array([255, 216, 255, 1])], 'test.jpg', { type: 'image/jpeg' })],
      },
    })
    async function correct(value: string, expected: RegExp) {
      fireEvent.change(screen.getByLabelText('Mesaj pentru Moti'), { target: { value } })
      await click('Trimite')
      await waitFor(() => expect(screen.getByLabelText('Mesaj pentru Moti')).toHaveValue(''), {
        timeout: 8000,
      })
      expect(document.body.textContent).toMatch(expected)
    }
    if (role === 'CLUB') await correct('Mai bine avans 25%', /25% avans/)
    else {
      await correct('Schimbă prețul la 15,50 lei', /18:00.*15,50 lei/)
      await correct('Mai bine la 6 și un sfert seara', /18:15.*15,50 lei/)
    }
    await click('Verifică oferta')
    await screen.findByText('Confirm salvarea', {}, { timeout: 8000 })
    expect(await call('read')).toEqual([])
    await click('Anulează')
    await screen.findByText('Verifică oferta', {}, { timeout: 8000 })
    expect(await call('read')).toEqual([])
    await click('Verifică oferta')
    await click('Confirm salvarea')
    await screen.findByText('Ofertă recitită după salvare.', {}, { timeout: 8000 })
    second.unmount()
    const rows = await call('read')
    expect(rows).toHaveLength(1)
    expect(rows[0]).toMatchObject(
      role === 'CLUB'
        ? {
            title: 'Munții',
            capacity: 30,
            depositValue: 25,
            adultPrice: 150000,
            periodStart: '2027-07-01',
          }
        : {
            name: 'Bazin',
            price: 1550,
            locationId,
            schedule: [{ weekday: 2, start: '18:15', end: '19:00' }],
          },
    )
    render(<ConnectedAgent connection={connection} />)
    await screen.findByText('Uită locația', {}, { timeout: 8000 })
    await click('Oferte salvate')
    await click(/^Redeschide /)
    expect(screen.getByText(/Din baza locală/)).toHaveTextContent(
      role === 'CLUB' ? '1.500,00 lei' : '15,50 lei',
    )
    await click('Uită locația')
    await screen.findByText(/Niciuna/, {}, { timeout: 8000 })
  } finally {
    child.stdin.end()
  }
})

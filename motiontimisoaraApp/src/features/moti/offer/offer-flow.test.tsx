import { fireEvent, screen, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, test, vi } from 'vitest'
import { course, openOffer, start, user, write } from '@/test/moti-offer-flow'
import { resetServer, server } from '@/test/moti-offer-server'
import { imageFile } from '@/test/image-files'
vi.mock(
  '@/features/own-club/use-acting-as',
  async () => (await import('@/test/own-club')).withoutOwnedClub,
)
vi.mock('@/lib/auth-context', async () => (await import('@/test/moti-offer-server')).authMock)
vi.mock('@/lib/supabase', async () => ({
  supabase: (await import('@/test/moti-offer-server')).supabaseMock.supabase,
}))
const save = vi.hoisted(() => vi.fn())
vi.mock('@/api/moti-save', () => ({ saveMotiOffer: save, MotiSaveError: class extends Error {} }))
beforeEach(() => {
  resetServer()
  save.mockReset()
})
describe.each(['COACH', 'CLUB'])('%s', (role) => {
  test.each([
    ['course', course],
    [
      'activity',
      'Creează o activitate de înot „Delfinii”, la Sala Mare, 10.08.2030, 17:00-18:00, 12 locuri, 50 lei, descriere: Lecții în apă',
    ],
    [
      'camp',
      'Creează o tabără „Delfinii”, la Sala Mare, 10.08.2030 - 15.08.2030, 20 locuri, 500 lei',
    ],
  ])('%s: corecție înainte de confirmare și deschidere după succes', async (kind, text) => {
    server.account = { id: 'u1', role }
    const base = role === 'CLUB' ? '/club' : '/coach'
    const { router } = start(base)
    const path = base + '/offers/demo/edit'
    save.mockResolvedValue({ path })
    await openOffer()
    await write(text)
    const camp = kind === 'camp'
    if (camp) {
      expect(screen.queryByRole('button', { name: 'Creează și publică' })).toBeNull()
      expect(screen.getAllByText(/peste 25 h/)).toHaveLength(1)
      fireEvent.change(screen.getByLabelText('Poza ofertei'), {
        target: { files: [imageFile('test.jpg')] },
      })
      await screen.findByText(/Tabăra devine publică/)
      expect(screen.getByRole('button', { name: 'Elimină poza' })).toBeVisible()
    } else if (role === 'CLUB') await write('Antrenor: Luca')
    await write('25 locuri')
    const label = camp ? 'Creează și publică' : 'Creează'
    expect(screen.getByRole('log')).toHaveTextContent(
      camp ? 'Tabăra devine publică' : 'Ciornă inactivă',
    )
    if (camp) expect(screen.getAllByText(/peste 25 h/)).toHaveLength(1)
    expect(save).not.toHaveBeenCalled()
    expect(screen.queryByRole('button', { name: label })).toBeNull()
    expect(screen.queryByRole('button', { name: 'Anulează' })).toBeNull()
    await write(label)
    expect(save).toHaveBeenCalledOnce()
    expect(save.mock.calls[0][0]).toMatchObject({ kind, capacity: 25, name: 'Delfinii' })
    expect(server.invoke).toHaveBeenCalled()
    for (const call of server.invoke.mock.calls) {
      expect(call[0]).toBe('moti-offer')
      expect(JSON.stringify(call[1])).not.toContain('hero')
    }
    expect(server.writes).toEqual([])
    await user.click(await screen.findByRole('link', { name: 'Deschide oferta' }))
    await waitFor(() => expect(router.state.location.pathname).toBe(path))
    expect(JSON.stringify(router.state.location)).not.toContain('Delfinii')
  })
})
test('ajutor, mesaje sensibile și confirmare fără rezumat nu salvează', async () => {
  start('/coach')
  await openOffer()
  await write('Cum adaug un curs?')
  expect(screen.getByRole('log')).not.toHaveTextContent('Ciornă inactivă')
  await write('Curs 0722123456')
  expect(screen.getByRole('log')).not.toHaveTextContent('0722123456')
  await write('Creează-l')
  expect(screen.getByRole('log')).toHaveTextContent(/rezumat complet/)
  expect(save).not.toHaveBeenCalled()
  expect(server.invoke).not.toHaveBeenCalled()
})
test('cu funcția oprită rămâne ajutorul', async () => {
  vi.stubEnv('VITE_MOTI_OFFER', '0')
  start('/coach')
  await user.click(screen.getByRole('button', { name: 'Ajutor' }))
  expect(await screen.findByText(/Nu completez și nu salvez nimic/)).toBeVisible()
  expect(screen.queryByLabelText('Mesaj pentru Moti')).toBeNull()
})

import { cleanup, screen, waitFor } from '@testing-library/react'
import { beforeEach, expect, test, vi } from 'vitest'
import { course, openOffer, start, user, write } from '@/test/moti-offer-flow'
import { resetServer, server } from '@/test/moti-offer-server'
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
async function ready() {
  const view = start('/coach')
  await openOffer()
  await write(course)
  return view
}
test('după timeout se reia aceeași cerere, fără modificare sau dublare după succes', async () => {
  save
    .mockRejectedValueOnce(new Error('timeout'))
    .mockResolvedValue({ path: '/coach/courses/demo' })
  await ready()
  await write('Creează-l')
  const retry = await screen.findByRole('button', { name: 'Reîncearcă aceeași cerere' })
  expect(screen.getByRole('textbox')).toBeDisabled()
  await user.click(retry)
  await screen.findByRole('link', { name: 'Deschide oferta' })
  expect(save.mock.calls[0][1]).toBeTruthy()
  expect(save.mock.calls[1]).toEqual(save.mock.calls[0])
  await write('Creează')
  expect(save).toHaveBeenCalledTimes(2)
})
test('anularea invalidează confirmarea', async () => {
  await ready()
  await write('nu crea')
  await write('Creează')
  expect(save).not.toHaveBeenCalled()
  expect(screen.queryByRole('button', { name: 'Creează' })).toBeNull()
})
test('datele nu ajung în istoric sau stocare, răspunsul întârziat nu trece în alt cont', async () => {
  let finish!: (result: unknown) => void
  save.mockReturnValue(
    new Promise((resolve) => {
      finish = resolve
    }),
  )
  const { router, refresh } = await ready()
  await write('Creează')
  expect(save).toHaveBeenCalledOnce()
  expect(JSON.stringify([router.state.location, localStorage, sessionStorage])).not.toContain(
    'Delfinii',
  )
  server.account = { id: 'u2', role: 'COACH' }
  await router.navigate('/coach')
  refresh()
  finish({ path: '/coach/courses/demo' })
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  await openOffer()
  expect(screen.getByRole('log')).not.toHaveTextContent('Delfinii')
  expect(screen.queryByRole('link', { name: 'Deschide oferta' })).toBeNull()
})

test('închiderea panoului păstrează conversația, remontarea aplicației o golește', async () => {
  await ready()
  await user.keyboard('{Escape}')
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  await openOffer()
  expect(screen.getByRole('log')).toHaveTextContent('Delfinii')
  await write('Anulează')
  expect(screen.getByRole('log')).toHaveTextContent('Delfinii')
  expect(screen.getByRole('log')).toHaveTextContent('Am oprit pregătirea ofertei.')
  cleanup()
  start('/coach')
  await openOffer()
  expect(screen.getByRole('log')).not.toHaveTextContent('Delfinii')
})

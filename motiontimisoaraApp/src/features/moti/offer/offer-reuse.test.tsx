import { screen, waitFor, within } from '@testing-library/react'
import { beforeEach, describe, expect, test, vi } from 'vitest'

import { puneHeroValid } from '@/test/hero-photo'
import { KINDS, note, openForm, openOffer, start, user, write } from '@/test/moti-offer-flow'
import { answer, BAZIN, resetServer, server } from '@/test/moti-offer-server'
import { setPickerValue } from '@/test/pickers'
import { pickSelectMenuValue } from '@/test/select-menu'

vi.mock(
  '@/features/own-club/use-acting-as',
  async () => (await import('@/test/own-club')).withoutOwnedClub,
)
vi.mock('@/lib/auth-context', async () => (await import('@/test/moti-offer-server')).authMock)
vi.mock('@/lib/supabase', async () => ({
  supabase: (await import('@/test/moti-offer-server')).supabaseMock.supabase,
}))
vi.mock('@/api/offer-hero', () => ({
  schimbaPozaOferta: vi.fn().mockResolvedValue('hero.jpg'),
  renuntaLaOfertaFaraHero: vi.fn(),
}))
vi.mock('@/api/camp-photos', async (actual) => ({
  ...(await actual<object>()),
  schimbaPozaHero: vi.fn(),
}))

beforeEach(resetServer)

const propose = async (draft: Record<string, unknown>, message = 'curs') => {
  answer({ status: 'proposal', draft })
  await write(message)
  await openForm()
}

test('a correction replaces what Moti filled in the open form', async () => {
  start('/coach')
  await openOffer()
  const first = { name: 'Delfinii', description: 'Text', location: 'Bazin Olimpic', weekday: 2 }
  await propose({ kind: 'course', ...first })
  await note()
  await user.click(screen.getByRole('button', { name: 'Ajutor' }))
  await propose({ kind: 'course', name: 'Rechinii', weekday: 4 }, 'corectura')
  await waitFor(() => expect(screen.getByLabelText(/^Nume curs/)).toHaveValue('Rechinii'))
  expect(screen.getByLabelText(/^Descriere/)).toHaveValue('')
  expect(screen.getByRole('button', { name: 'Marți' })).toHaveAttribute('aria-pressed', 'false')
  expect(screen.getByRole('button', { name: 'Joi' })).toHaveAttribute('aria-pressed', 'true')
  const help = await note()
  expect(help).toHaveTextContent('Completate: titlul și ziua de joi.')
  expect(help).toHaveTextContent('Am golit ce nu mai e în ofertă: descrierea și locul.')
  expect(help).not.toHaveTextContent('Am păstrat')
})

test('a correction keeps what the person changed and says so', async () => {
  start('/coach')
  await openOffer()
  await propose({ kind: 'course', name: 'Delfinii', description: 'Text', weekday: 2 })
  await note()
  await user.type(screen.getByLabelText(/^Nume curs/), ' mici')
  const day = screen.getByRole('group', { name: 'Marți' })
  setPickerValue(within(day).getByLabelText('Ora start'), '18:00')
  await user.click(screen.getByRole('button', { name: 'Ajutor' }))
  await propose({ kind: 'course', name: 'Rechinii', description: 'Alt text', weekday: 4 }, 'alta')
  await waitFor(() => expect(screen.getByLabelText(/^Descriere/)).toHaveValue('Alt text'))
  expect(screen.getByLabelText(/^Nume curs/)).toHaveValue('Delfinii mici')
  expect(screen.getByRole('button', { name: 'Marți' })).toHaveAttribute('aria-pressed', 'true')
  expect(screen.getByRole('button', { name: 'Joi' })).toHaveAttribute('aria-pressed', 'false')
  expect(await note()).toHaveTextContent('Am păstrat ce ai completat tu: titlul și programul.')
})

test('a corrected camp title moves its page address too', async () => {
  start('/coach')
  await openOffer()
  await propose({ kind: 'camp', name: 'Vulturii' })
  await note()
  await user.click(screen.getByRole('button', { name: 'Ajutor' }))
  await propose({ kind: 'camp', name: 'Retezat' }, 'corectura')
  await waitFor(() => expect(screen.getByLabelText(/^Titlu/)).toHaveValue('Retezat'))
  expect(screen.getByLabelText(/^Adresa paginii/)).toHaveValue('retezat')
})

test('going back and forward does not fill the form again', async () => {
  const { router } = start('/coach')
  await openOffer()
  await propose({ kind: 'course', name: 'Delfinii' })
  await note()
  await router.navigate(-1)
  await screen.findByText('Panou antrenor')
  await router.navigate(1)
  expect(await screen.findByLabelText(/^Nume curs/)).toHaveValue('')
  expect(screen.queryByRole('region', { name: 'Ajutor de la Moti' })).not.toBeInTheDocument()
})

async function completeAndSave(kind: 'course' | 'activity' | 'camp', club: boolean) {
  await puneHeroValid()
  if (kind === 'camp') {
    setPickerValue(screen.getByLabelText(/^Începe/), '2027-07-10')
    setPickerValue(screen.getByLabelText(/^Se termină/), '2027-07-17')
    await user.click(screen.getByRole('button', { name: 'Continuă' }))
    await user.type(await screen.findByLabelText('De la (ani)'), '6')
    await user.type(screen.getByLabelText('Până la (ani)'), '8')
    await user.type(screen.getAllByLabelText('Componentă')[0], 'Cazare')
    await user.type(screen.getAllByLabelText(/Sumă \(/)[0], '400')
    await user.click(screen.getByRole('button', { name: 'Continuă' }))
    await user.click(await screen.findByRole('button', { name: 'Creează tabăra' }))
    return
  }
  await pickSelectMenuValue(screen.getByLabelText(/^Sport/), 's1')
  if (club) await pickSelectMenuValue(screen.getByLabelText(/^Antrenor/), 'coach-1')
  await user.type(screen.getByLabelText(/^Preț.*\(\s*lei\s*\)/), '80')
  if (kind === 'activity') setPickerValue(screen.getByLabelText(/^Data/), '2027-07-10')
  const start = kind === 'activity' ? /^Ora început/ : 'Ora start'
  setPickerValue(screen.getByLabelText(start), '18:00')
  setPickerValue(screen.getByLabelText(/^Ora final/), '19:00')
  await user.click(screen.getByRole('button', { name: 'Salvează' }))
}

describe.each(['COACH', 'CLUB'])('%s after saving', (role) => {
  test.each(KINDS)('$kind: the used offer is gone from the chat', async ({ kind, path }) => {
    server.account = { id: 'u1', role }
    const base = role === 'CLUB' ? '/club' : '/coach'
    const { router } = start(base)
    await openOffer()
    const draft = { name: 'Delfinii', description: 'Text', location: 'Bazin Olimpic', weekday: 2 }
    await propose({ kind, ...draft }, 'oferta veche')
    await note()
    await completeAndSave(kind, role === 'CLUB')
    await waitFor(() => expect(router.state.location.pathname).toBe(`${base}/${path}`))
    await openOffer()
    expect(screen.queryByText('oferta veche')).not.toBeInTheDocument()
    answer({ status: 'clarify', reply: 'Cum?' })
    await write('alta oferta')
    await screen.findByText('Cum?')
    expect(server.invoke.mock.lastCall?.[1].body).not.toHaveProperty('draft')
    await router.navigate(-1)
    expect(screen.queryByRole('region', { name: 'Ajutor de la Moti' })).not.toBeInTheDocument()
  })
})

test('a draft changed after the form was opened survives the save', async () => {
  const { router } = start('/coach')
  await openOffer()
  await propose({ kind: 'activity', name: 'Delfinii', description: 'Text', location: BAZIN.name })
  await note()
  await user.click(screen.getByRole('button', { name: 'Ajutor' }))
  answer({ status: 'proposal', draft: { kind: 'course', name: 'Foci' } })
  await write('inca un curs numit foci')
  await screen.findByText('Foci')
  await user.click(screen.getByRole('button', { name: 'Închide' }))
  await completeAndSave('activity', false)
  await waitFor(() => expect(router.state.location.pathname).toBe('/coach/activities'))
  await user.click(screen.getByRole('button', { name: 'Ajutor' }))
  expect(await screen.findByText('Foci')).toBeInTheDocument()
})

test('another offer starts from nothing and keeps the focus in the chat', async () => {
  start('/coach')
  await openOffer()
  answer({ status: 'proposal', draft: { kind: 'course', name: 'Delfinii' } })
  await write('curs delfinii')
  const chat = screen.getByRole('region', { name: 'Conversația despre ofertă' })
  expect(chat).toHaveFocus()
  await user.click(await screen.findByRole('button', { name: 'Altă ofertă' }))
  expect(chat).toHaveFocus()
  expect(screen.queryByText('curs delfinii')).not.toBeInTheDocument()
  answer({ status: 'clarify', reply: 'Cum?' })
  await write('alta')
  await screen.findByText('Cum?')
  expect(server.invoke.mock.lastCall?.[1].body).toEqual({ message: 'alta' })
})

test('the answer replaces the whole draft, even with another kind', async () => {
  const { router } = start('/coach')
  await openOffer()
  answer({
    status: 'proposal',
    draft: { kind: 'course', name: 'Delfinii', description: 'Vechi', weekday: 2 },
  })
  await write('curs delfinii')
  await screen.findByText('Vechi')
  await propose({ kind: 'camp', name: 'Vulturii' }, 'tabara vulturii')
  expect(router.state.location.pathname).toBe('/coach/camps/new')
  expect(await screen.findByLabelText(/^Titlu/)).toHaveValue('Vulturii')
  expect(screen.getByLabelText(/^Descriere/)).toHaveValue('')
})

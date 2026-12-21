import { screen, waitFor, within } from '@testing-library/react'
import { beforeEach, describe, expect, test, vi } from 'vitest'

import { KINDS, note, openForm, openOffer, start, user, write } from '@/test/moti-offer-flow'
import { answer, resetServer, server } from '@/test/moti-offer-server'

vi.mock(
  '@/features/own-club/use-acting-as',
  async () => (await import('@/test/own-club')).withoutOwnedClub,
)
vi.mock('@/lib/auth-context', async () => (await import('@/test/moti-offer-server')).authMock)
vi.mock('@/lib/supabase', async () => ({
  supabase: (await import('@/test/moti-offer-server')).supabaseMock.supabase,
}))

beforeEach(resetServer)

describe.each(['COACH', 'CLUB'])('%s', (role) => {
  test.each(KINDS)('$kind: opens the form prefilled and saves nothing', async (item) => {
    server.account = { id: 'u1', role }
    const base = role === 'CLUB' ? '/club' : '/coach'
    const { router } = start(base)
    await openOffer()
    const draft = {
      kind: item.kind,
      name: 'Înot pentru începători',
      description: 'Lecții în apă mică.',
      location: 'bazin olimpic',
      weekday: 4,
    }
    answer({
      status: 'proposal',
      draft,
      note: 'Prețul, locurile și orele se completează în formular.',
    })
    await write('vreau inot joi la bazin olimpic, 50 lei, 12 locuri')
    await openForm()
    expect(router.state.location.pathname).toBe(`${base}/${item.path}/new`)
    expect(JSON.stringify(router.state.location)).not.toContain('Înot')
    const help = await note()
    expect(help).toHaveTextContent(/titlul.*descrierea.*locul/)
    expect(help).toHaveTextContent('Verifică tot înainte să salvezi.')
    expect(screen.getByLabelText(item.name)).toHaveValue('Înot pentru începători')
    expect(screen.getByLabelText(/^Descriere/)).toHaveValue('Lecții în apă mică.')
    expect(screen.getAllByText(/Bazin Olimpic/).length).toBeGreaterThan(0)
    for (const label of [/^Preț/, /^Locuri/, /^Capacitate/]) {
      for (const field of screen.queryAllByLabelText(label, { selector: 'input' }))
        expect(field).toHaveValue(field.getAttribute('type') === 'number' ? null : '')
    }
    if (item.kind === 'course') {
      expect(screen.getByRole('button', { name: 'Joi' })).toHaveAttribute('aria-pressed', 'true')
    } else {
      expect(help).toHaveTextContent('Ai spus joi. Alege tu data.')
    }
    await user.click(within(help).getByText('Ce ai scris în chat'))
    expect(within(help).getByText(/50 lei, 12 locuri/)).toBeVisible()
    expect(server.writes).toEqual([])
    expect(server.invoke.mock.calls.map(([name]) => name)).toEqual(['moti-offer'])
  })
})

test('an unknown place stays empty and shows what was written', async () => {
  start('/coach')
  await openOffer()
  answer({ status: 'proposal', draft: { kind: 'course', location: 'sala din parc' } })
  await write('curs la sala din parc')
  await openForm()
  const help = await note()
  expect(help).toHaveTextContent('Moti nu a completat nimic.')
  expect(help).toHaveTextContent('Alege tu locul din listă. Ai scris „sala din parc”.')
})

test('a failed place list does not stop the other fields', async () => {
  server.locationsFail = true
  start('/coach')
  await openOffer()
  answer({
    status: 'proposal',
    draft: { kind: 'camp', name: 'Retezat', location: 'Bazin Olimpic' },
  })
  await write('tabara retezat la bazin olimpic')
  await openForm()
  expect(await note()).toHaveTextContent('Alege tu locul din listă.')
  expect(screen.getByLabelText(/^Titlu/)).toHaveValue('Retezat')
  expect(screen.getByLabelText(/^Adresa paginii/)).toHaveValue('retezat')
})

test('what is already typed in the same form is kept', async () => {
  const { router } = start('/coach/courses/new')
  await user.type(await screen.findByLabelText(/^Nume curs/), 'Numele meu')
  await openOffer()
  answer({ status: 'proposal', draft: { kind: 'course', name: 'Alt nume', description: 'Text' } })
  await write('curs')
  await openForm()
  const help = await note()
  expect(screen.getByLabelText(/^Nume curs/)).toHaveValue('Numele meu')
  expect(screen.getByLabelText(/^Descriere/)).toHaveValue('Text')
  expect(help).toHaveTextContent('Completate: descrierea.')
  expect(help).toHaveTextContent('Am păstrat ce ai completat tu: titlul.')
  expect(router.state.location.state).toBeNull()
})

test('leaving another form with typed data asks first, then opens the prefilled one', async () => {
  const { router } = start('/coach/activities/new')
  await user.type(await screen.findByLabelText(/^Nume/), 'Ceva')
  await openOffer()
  answer({ status: 'proposal', draft: { kind: 'course', name: 'Înot' } })
  await write('curs inot')
  await openForm()
  await screen.findByText('Renunți la modificări?')
  expect(router.state.location.pathname).toBe('/coach/activities/new')
  await user.click(screen.getByRole('button', { name: 'Renunț' }))
  await note()
  expect(screen.getByLabelText(/^Nume curs/)).toHaveValue('Înot')
})

test('a form opened later by hand is not prefilled', async () => {
  const { router } = start('/coach')
  await openOffer()
  answer({ status: 'proposal', draft: { kind: 'course', name: 'Înot' } })
  await write('curs inot')
  await openForm()
  await note()
  await user.click(screen.getByRole('button', { name: 'Pleacă' }))
  await router.navigate('/coach/courses/new')
  expect(await screen.findByLabelText(/^Nume curs/)).toHaveValue('')
  expect(screen.queryByRole('region', { name: 'Ajutor de la Moti' })).not.toBeInTheDocument()
})

test('the last draft goes back with the next message and a cancel forgets it', async () => {
  start('/coach')
  await openOffer()
  answer({ status: 'proposal', draft: { kind: 'course', name: 'Înot' } })
  await write('curs inot')
  await screen.findByRole('button', { name: 'Deschide formularul' })
  answer({ status: 'cancelled' })
  await write('renunt')
  await screen.findByText(/Am renunțat la ofertă/)
  expect(screen.getByRole('button', { name: 'Tabără' })).toBeInTheDocument()
  answer({ status: 'clarify', reply: 'Spune dacă vrei un curs, o activitate sau o tabără.' })
  await write('altceva')
  await screen.findByText(/Spune dacă vrei/)
  expect(server.invoke.mock.calls.map(([, options]) => options.body)).toEqual([
    { message: 'curs inot' },
    { message: 'renunt', draft: { kind: 'course', name: 'Înot' } },
    { message: 'altceva' },
  ])
})

test.each([
  ['off', /^Nu pot pregăti oferta acum\. Poți completa direct formularul\.$/],
  ['limit', /Ai atins limita de mesaje/],
  ['failed', /^Nu pot pregăti oferta acum\. Poți completa direct formularul\.$/],
])('%s: says so and leaves the forms open', async (reason, text) => {
  const { router } = start('/coach')
  await openOffer()
  answer({ status: 'unavailable', reason })
  await write('curs inot')
  expect(await screen.findByText(text)).toBeInTheDocument()
  expect(server.invoke).toHaveBeenCalledTimes(1)
  await user.click(screen.getByRole('button', { name: 'Curs' }))
  expect(router.state.location.pathname).toBe('/coach/courses/new')
})

test('a server stop shows its own reason', async () => {
  const { router } = start('/coach')
  await openOffer()
  const reply = 'Mesajul e prea lung sau pare copiat. Scrie pe scurt ce ofertă vrei.'
  answer({ status: 'stopped', draft: { kind: 'course' }, reply })
  await write('curs inot')
  expect(await screen.findByText(reply)).toBeInTheDocument()
  await user.click(screen.getByRole('button', { name: 'Deschide formularul gol' }))
  expect(router.state.location.pathname).toBe('/coach/courses/new')
  expect(await screen.findByLabelText(/^Nume curs/)).toHaveValue('')
})

test('a message with a phone number stays on the device', async () => {
  const { router } = start('/coach')
  await openOffer()
  await write('curs, suna la 0722 123 456')
  expect(
    await screen.findByText(
      'Mesajul pare să conțină date personale, așa că nu l-am folosit. Scoate numele, contactele și datele de sănătate sau deschide formularul gol.',
    ),
  ).toBeInTheDocument()
  expect(screen.getByText('Deschide formularul gol pentru:')).toBeInTheDocument()
  expect(server.invoke).not.toHaveBeenCalled()
  await user.click(screen.getByRole('button', { name: 'Activitate' }))
  expect(router.state.location.pathname).toBe('/coach/activities/new')
  expect(await screen.findByLabelText(/^Nume/)).toHaveValue('')
})

test('nothing from the chat reaches the old guide, whatever the answer', async () => {
  start('/coach')
  await openOffer()
  const answers = [
    { status: 'unavailable', reason: 'failed' },
    { status: 'unavailable', reason: 'off' },
    { status: 'unavailable', reason: 'limit' },
    { status: 'stopped' },
    { status: 'clarify', reply: 'Cum?' },
    { status: 'form', reply: 'Cifre.' },
    { status: 'necunoscut' },
  ]
  for (const item of answers) {
    answer(item)
    await write('unde vad prezentele')
    await waitFor(() =>
      expect(screen.queryByText('Moti pregătește oferta…')).not.toBeInTheDocument(),
    )
  }
  server.invoke.mockRejectedValueOnce(new Error('rețea'))
  await write('unde vad prezentele')
  await waitFor(() => expect(screen.queryByText('Moti pregătește oferta…')).not.toBeInTheDocument())
  await user.click(screen.getByRole('button', { name: 'Înapoi la ajutor' }))
  await user.type(screen.getByRole('textbox', { name: 'Întrebarea ta' }), 'curs joi cu maria')
  await user.click(screen.getByRole('button', { name: 'Trimite' }))
  expect(server.invoke.mock.calls.map(([name]) => name)).toEqual(
    Array.from({ length: answers.length + 1 }, () => 'moti-offer'),
  )
})

test('the text and the draft stay only in memory and go away at sign-out', async () => {
  const stored = vi.spyOn(Storage.prototype, 'setItem')
  const { refresh, router, queryClient } = start('/coach')
  await openOffer()
  answer({ status: 'proposal', draft: { kind: 'course', name: 'Secret', description: 'Ascuns' } })
  await write('secret si ascuns')
  await openForm()
  await note()
  const traces = JSON.stringify([
    stored.mock.calls,
    { ...localStorage },
    { ...sessionStorage },
    document.cookie,
    window.history.state,
    window.location.href,
    router.state.location,
    queryClient
      .getQueryCache()
      .getAll()
      .map((query) => [query.queryKey, query.state.data]),
    queryClient
      .getMutationCache()
      .getAll()
      .map((mutation) => mutation.state),
  ])
  expect(traces).not.toMatch(/secret|ascuns/i)
  const account = server.account
  server.account = null
  await router.navigate('/coach')
  refresh()
  expect(screen.queryByRole('button', { name: 'Ajutor' })).not.toBeInTheDocument()
  server.account = account
  await router.navigate('/coach/camps/new')
  refresh()
  await openOffer()
  expect(screen.queryByText('secret si ascuns')).not.toBeInTheDocument()
  expect(screen.queryByRole('button', { name: 'Deschide formularul' })).not.toBeInTheDocument()
})

test('another account finds neither the messages nor the draft', async () => {
  const { refresh, router } = start('/coach')
  await openOffer()
  answer({ status: 'proposal', draft: { kind: 'course', name: 'Înot' } })
  await write('curs inot')
  await openForm()
  await note()
  server.account = { id: 'u2', role: 'COACH' }
  await router.navigate('/coach')
  refresh()
  await openOffer()
  expect(screen.queryByText('curs inot')).not.toBeInTheDocument()
  expect(screen.queryByRole('button', { name: 'Deschide formularul' })).not.toBeInTheDocument()
})

test('an answer that arrives after the account changed is dropped', async () => {
  const { refresh, router } = start('/coach')
  await openOffer()
  let settle!: (value: unknown) => void
  server.invoke.mockReturnValueOnce(new Promise((done) => (settle = done)))
  await write('curs inot')
  server.account = { id: 'u2', role: 'COACH' }
  await router.navigate('/coach')
  refresh()
  settle({ data: { status: 'proposal', draft: { kind: 'course', name: 'Înot' } }, error: null })
  await openOffer()
  expect(screen.queryByText('Deschide formularul')).not.toBeInTheDocument()
})

test('help questions are answered only from the local guides', async () => {
  start('/coach')
  await user.click(screen.getByRole('button', { name: 'Ajutor' }))
  await user.type(
    await screen.findByRole('textbox', { name: 'Întrebarea ta' }),
    'curs joi cu maria',
  )
  await user.click(screen.getByRole('button', { name: 'Trimite' }))
  await waitFor(() => expect(screen.queryByText('Moti caută…')).not.toBeInTheDocument())
  expect(server.invoke).not.toHaveBeenCalled()
})

test('the note is visible before the first message', async () => {
  start('/coach')
  await openOffer()
  const heading = screen.getByRole('region', { name: 'Înainte să scrii' })
  expect(heading).toHaveTextContent(
    'Spune-mi ce ofertă vrei: numele, locul și ziua. Completez ce înțeleg, iar restul adaugi tu în formular.',
  )
  expect(heading).toHaveTextContent(
    'Nu scrie nume de copii sau părinți, telefoane, adrese de acasă ori date de sănătate.',
  )
  expect(
    screen.getByText(/Moti e un asistent automat și poate greși\. Nu scrie date personale\./),
  ).toBeInTheDocument()
  expect(screen.getByRole('dialog')).not.toHaveTextContent(/OpenAI|asistent AI/)
})

test('with the switch off the panel is the one of today', async () => {
  vi.stubEnv('VITE_MOTI_OFFER', '0')
  start('/coach')
  await user.click(screen.getByRole('button', { name: 'Ajutor' }))
  expect(
    await screen.findByText(
      'Îți arăt unde găsești lucrurile. Nu completez și nu salvez nimic în locul tău.',
    ),
  ).toBeInTheDocument()
  expect(screen.queryByRole('button', { name: 'Creează o ofertă' })).not.toBeInTheDocument()
})

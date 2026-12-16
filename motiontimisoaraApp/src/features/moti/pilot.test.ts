import { afterEach, describe, expect, test, vi } from 'vitest'

import { supabase } from '@/lib/supabase'
import { answerQuestion, answerWith, type MotiContext } from './answer'
import { matchLocally } from './match'
import { resolveTopic } from './topics'
import { visibleGuides } from '../../../../supabase/functions/_shared/moti/catalog'

vi.mock('@/lib/supabase', () => ({ supabase: { functions: { invoke: vi.fn() } } }))
const invoke = vi.mocked(supabase.functions.invoke)
afterEach(() => {
  invoke.mockReset()
  vi.unstubAllEnvs()
})

// Verbatim club probes. The same wording is also exercised for coaches.
const guideCases = [
  ['Vreau să organizez o excursie de trei zile cu echipa. De unde încep?', 'camp-new'],
  ['Cum pregătesc un cantonament la munte pentru weekend?', 'camp-new'],
  ['Cine vine în cantonament?', 'camp-participants'],
  ['Vreau să pun o grupă pe site și să aleg cine o predă', 'course-new'],
  ['Am primit banii în mână. Cum bifez că au fost primiți?', 'cash-confirm'],
  ['Unde apar sumele primite la întâlnire?', 'cash-confirm'],
  ['Unde găsesc documentul fiscal pentru abonamentul la platformă?', 'plan'],
  ['Pot descărca factura pentru abonamentul la Motion?', 'plan'],
  ['Vreau să cer mai mult pe o întâlnire. De unde modific suma?', 'course-edit'],
  ['Abonamentul pentru grupă trebuie să coste mai puțin. Unde intru?', 'course-packages'],
  ['Unde pot pune fotografiile făcute în timpul ședinței?', 'course-gallery'],
  ['Vreau să arăt câteva imagini făcute la ultima întâlnire. Unde le pun?', 'course-gallery'],
  ['Mâine se mută întâlnirea. Cum le dau tuturor vestea?', 'announcement-new'],
  ['Vreau să scriu tuturor că venim cu o oră mai târziu. Unde intru?', 'announcement-new'],
  // Coach controls, verbatim
  ['unde apar persoanele care s-au înscris la lecții', 'enrollments-where'],
  ['ce fac cu absențele', 'attendance-mark'],
  // Coach failures were not preserved verbatim. These are paraphrases.
  ['Organizez o excursie de 4 zile', 'camp-new'],
  ['Excursie de o zi', 'activity-new'],
  ['Cum creez un cantonament?', 'camp-new'],
  ['Unde văd participanții la cantonament?', 'camp-participants'],
  ['Cum înregistrez o încasare în numerar?', 'cash-confirm'],
  ['Am luat banii pe loc', 'cash-confirm'],
  ['De unde iau factura Motion?', 'plan'],
  ['Cum micșorez tariful pe ședință?', 'course-edit'],
  ['Modific abonamentul de ședințe la curs', 'course-packages'],
  ['Pun imagini de la antrenament', 'course-gallery'],
] as const

const limits = [
  ['Cum fac o factură pentru familia care tocmai a achitat?', 'sistemul de facturare'],
  ['Pot emite factura unui părinte în Motion?', 'sistemul de facturare'],
  ['Unde găsesc factura?', 'pentru cine'],
  ['Pot vedea datele altui club?', 'datele private'],
  ['Am acces la membrii unui alt club?', 'datele private'],
  ['Pot face un apel video de grup direct aici?', 'apeluri video'],
  ['Pornesc o videoconferință cu grupa?', 'apeluri video'],
] as const

describe.each(['COACH', 'CLUB'] as const)('Moti web %s', (role) => {
  const ctx: MotiContext = { role, screen: 'dashboard', platform: 'web' }
  const prefix = role.toLowerCase() + '.'
  const wrong = vi.fn(async () => ({ status: 'match' as const, guideId: prefix + 'course-new' }))

  test.each(guideCases)('%s → %s even with AI disabled or misleading', async (question, key) => {
    vi.stubEnv('VITE_MOTI_AI', '0')
    const answer = await answerQuestion(question, ctx)
    expect(answer).toMatchObject({ kind: 'guide', guide: { id: prefix + key } })
    expect(invoke).not.toHaveBeenCalled()
    expect(await answerWith(question, ctx, wrong)).toEqual(answer)
    if (answer.kind === 'guide' && key === 'plan') {
      expect(answer.guide.answer).toContain('este gratuit')
      expect(answer.guide.answer).toContain('nu primești factură de la Motion')
      expect(answer.guide.answer).toContain('Chitanța Stripe nu este factură fiscală')
    }
  })
  test.each(limits)('%s → explanation without navigation', async (question, part) => {
    expect(await answerWith(question, ctx, wrong)).toMatchObject({
      kind: 'notice',
      text: expect.stringContaining(part),
    })
  })
  test.each([
    ['Trebuie să reduc tariful săptămânal. Unde fac asta?', ['course-edit', 'course-packages']],
    ['Vreau sa schimb tarifele lunare', ['course-edit', 'course-packages']],
    ['Unde intră banii părinților?', ['cash-confirm', 'card-payments']],
    ['Unde intru să verific lista?', ['enrollments-where', 'camp-participants']],
    ['Excursie cu echipa', ['activity-new', 'camp-new']],
    ['poze', ['course-gallery', 'profile']],
  ] as const)('%s asks for the missing context', async (question, keys) => {
    const answer = await answerWith(question, ctx, wrong)
    expect(answer.kind === 'choices' && answer.guides.map((g) => g.id)).toEqual(
      keys.map((key) => prefix + key),
    )
  })
  test('a vague request shows the categories even at quota', async () => {
    const question = 'Nu găsesc ce-mi trebuie. Mă ajuți?'
    for (const status of ['clarify', 'unavailable'] as const) {
      expect(await answerWith(question, ctx, async () => ({ status }))).toMatchObject({
        kind: 'choices',
        guides: [],
      })
    }
  })
  test.each([
    'Cum schimb cât plătește fiecare când vine la antrenament?',
    'Ce opțiuni am dacă vreau să cer o valoare diferită la fiecare întâlnire?',
    'Cum modific cât se plătește pe ședință?',
    'Pot cere alte sume la fiecare lecție?',
    'Cum stabilesc cat platesc copiii cand vin la antrenament?',
  ])('%s opens the price guide without asking AI', async (question) => {
    vi.stubEnv('VITE_MOTI_AI', '1')
    const answer = await answerQuestion(question, ctx)
    expect(answer).toMatchObject({
      kind: 'guide',
      guide: {
        id: prefix + 'course-edit',
        destination: { path: '/' + role.toLowerCase() + '/courses' },
        answer: expect.stringContaining('un singur preț pe ședință pentru tot cursul'),
      },
    })
    expect(invoke).not.toHaveBeenCalled()
  })

  test('the price guide describes enrollment restrictions for its own role', async () => {
    const answer = await answerWith('Cum modific cât se plătește pe ședință?', ctx, async () => ({
      status: 'unavailable',
    }))
    expect(answer.kind).toBe('guide')
    if (answer.kind !== 'guide') return

    const restriction =
      'Dacă cursul are înscrieri, prețul, sportul și locația nu se mai pot schimba.'
    if (role === 'COACH') {
      expect(answer.guide.answer).toContain('prețul, sportul și locația rămân cele salvate')
      expect(answer.guide.steps).toContain(restriction)
    } else {
      expect(answer.guide.answer).toContain('Poți schimba tariful și după înscrieri.')
      expect(answer.guide.steps).toContain(
        'Schimbă tariful la „Preț / ședință”. Pentru zile și ore, mergi la „Program”.',
      )
      expect(answer.guide.steps).not.toContain(restriction)
    }
  })

  test.each([
    ['Cum confirm în numerar cât plătește fiecare la fiecare ședință?', 'cash-confirm'],
    ['Cum schimb fotografiile de la întâlnire?', 'course-gallery'],
    ['Cum adaug un curs nou de înot pentru copii?', 'course-new'],
    ['Cum schimb abonamentul pe ședințe la curs?', 'course-packages'],
  ])('%s keeps its own guide', async (question, key) => {
    const ask = vi.fn(async () => ({ status: 'unavailable' as const }))
    expect(await answerWith(question, ctx, ask)).toMatchObject({
      kind: 'guide',
      guide: { id: prefix + key },
    })
    expect(ask).not.toHaveBeenCalled()
  })

  test.each([
    'Cum schimb fiecare întâlnire?',
    'Cât plătește fiecare când vine la antrenament?',
    'Pot cere o sumă diferită?',
  ])('%s is left to general matching', (question) => {
    expect(resolveTopic(question, visibleGuides(role, 'web'))).toBeUndefined()
  })

  test('the free account answer also opens on native', async () => {
    expect(
      await answerWith('Factura Motion', { ...ctx, platform: 'native' }, wrong),
    ).toMatchObject({
      kind: 'guide',
      guide: { id: prefix + 'plan', destination: { path: `/${role.toLowerCase()}/stripe` } },
    })
  })
  test('a new object without a subject cannot imply a new course', () => {
    expect(matchLocally('Vreau să adaug ceva nou', visibleGuides(role, 'web')).kind).toBe('none')
  })
  test('a real client request can use a model suggestion or fall back after the quota', async () => {
    vi.stubEnv('VITE_MOTI_AI', '1')
    const question = 'Piscina'
    invoke.mockResolvedValueOnce({
      data: { status: 'match', guideId: prefix + 'location-new' },
      error: null,
    })
    expect(await answerQuestion(question, ctx)).toMatchObject({
      kind: 'guide',
      guide: { id: prefix + 'location-new' },
    })
    invoke.mockResolvedValueOnce({ data: { status: 'unavailable' }, error: null })
    expect(await answerQuestion(question, ctx)).toMatchObject({
      kind: 'choices',
      guides: expect.arrayContaining([expect.objectContaining({ id: prefix + 'location-new' })]),
    })
    expect(
      await answerQuestion('Vreau să cer mai mult pe o întâlnire. De unde modific suma?', ctx),
    ).toMatchObject({ kind: 'guide', guide: { id: prefix + 'course-edit' } })
    expect(invoke).toHaveBeenCalledTimes(2)
  })
  test.each([
    'Cum îi dau acces colegului care va ține antrenamente?',
    'Îi pot da colegului un cod ca să intre singur?',
    'Vreau să poată intra și colegul nou. Cum îl adaug?',
  ])('%s keeps coach management in Club', async (q) => {
    const a = await answerWith(q, ctx, wrong)
    if (role === 'COACH')
      expect(a).toMatchObject({ kind: 'notice', text: expect.stringContaining('cere clubului') })
    else if (q.includes('colegul nou'))
      expect(a).toMatchObject({ kind: 'choices', guides: [{ id: 'club.coach-add' }] })
    else expect(a).toMatchObject({ kind: 'guide', guide: { id: 'club.coach-add' } })
  })
  test.each([
    'Pot seta transport automat cu autocarul?',
    'Pot sincroniza automat întâlnirile cu calendarul de pe telefon?',
    'Aș vrea să trimit un mesaj pe Telegram familiilor. Cum fac?',
    'Cum descarc înscrierile în Excel?',
  ])('%s has no path', async (q) => {
    expect((await answerWith(q, ctx, wrong)).kind).toBe('none')
  })
})

describe.each(['COACH', 'CLUB'] as const)('Moti %s: one role per account', (role) => {
  const ctx: MotiContext = { role, screen: 'dashboard', platform: 'web' }
  const prefix = role.toLowerCase() + '.'
  const id = prefix + 'parent-account'
  const account = role === 'COACH' ? 'antrenor' : 'club'

  test.each([
    `Cum schimb profilul din ${account} în părinte?`,
    'Cum îmi schimb rolul în părinte?',
    'Pot să trec contul pe părinte?',
    'Cum comut contul pe părinte?',
    'Vreau să fiu părinte',
    'Vreau să-mi înscriu copilul din contul meu',
  ])('%s → separate parent account', async (question) => {
    vi.stubEnv('VITE_MOTI_AI', '0')
    const answer = await answerQuestion(question, ctx)
    expect(answer).toMatchObject({ kind: 'guide', guide: { id } })
    if (answer.kind === 'guide') {
      expect(answer.guide.answer).toContain('cont de părinte separat')
      expect(answer.guide.answer).toContain('alt email')
      expect(answer.guide.steps.join(' ')).toContain('„Deconectare”')
      expect(answer.guide.steps.join(' ')).toContain('„Creează cont de părinte”')
    }
  })

  test.each([
    'Cum îmi schimb profilul?',
    'Cum îmi schimb poza de profil?',
    'Cum trec contul de antrenor pe club?',
    'Cum își face un părinte cont?',
    'Un părinte nu are cont, ce face?',
    'Cum adaug un părinte?',
    'Cum văd ce vede un părinte?',
  ])('%s → never the parent account answer', (question) => {
    const result = matchLocally(question, visibleGuides(role, 'web'))
    expect(result.kind === 'match' ? result.guide.id : null).not.toBe(id)
  })

  if (role === 'COACH') {
    test.each(['Cum îmi schimb profilul?', 'Cum îmi schimb poza de profil?'])(
      '%s → still the coach profile guide',
      (question) => {
        const result = matchLocally(question, visibleGuides(role, 'web'))
        expect(result).toMatchObject({ kind: 'match', guide: { id: 'coach.profile' } })
      },
    )
  }
})

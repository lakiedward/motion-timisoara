import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

import { describe, expect, test } from 'vitest'

import { findForbidden } from '../../../scripts/native-bundle-scan.mjs'
import {
  allowedGuide,
  guidesForRole,
  isMotiScreen,
  MOTI_CATEGORIES,
  MOTI_GUIDES,
  suggestionsFor,
  visibleGuides,
} from '../../../../supabase/functions/_shared/moti/catalog'
import { answerWith } from './answer'
import { matchLocally } from './match'
import { screenForPath } from './screen'

const routesSource = ['src/routes/router.tsx', 'src/routes/subscription-routes.tsx']
  .map((file) => readFileSync(resolve(process.cwd(), file), 'utf8'))
  .join('\n')
const routePaths = new Set([...routesSource.matchAll(/path: '([^']+)'/g)].map((m) => m[1]))

describe('Moti catalog', () => {
  test('ids are unique', () => {
    const ids = MOTI_GUIDES.map((guide) => guide.id)
    expect(new Set(ids).size).toBe(ids.length)
  })

  test('each role has at least 20 guides with steps', () => {
    for (const role of ['COACH', 'CLUB'] as const) {
      const guides = guidesForRole(role)
      expect(guides.length).toBeGreaterThanOrEqual(20)
      for (const guide of guides) {
        expect(guide.steps.length, guide.id).toBeGreaterThan(0)
        expect(guide.phrases.length, guide.id).toBeGreaterThanOrEqual(3)
        expect(guide.answer.length, guide.id).toBeLessThanOrEqual(160)
      }
    }
  })

  test('every destination is a static route of the guide role', () => {
    for (const guide of MOTI_GUIDES) {
      const { path } = guide.destination
      expect(routePaths.has(path), `${guide.id} → ${path}`).toBe(true)
      expect(path).not.toContain(':')
      const portal = guide.roles.includes('COACH') ? '/coach' : '/club'
      expect(guide.roles).toHaveLength(1)
      expect(path === portal || path.startsWith(`${portal}/`), guide.id).toBe(true)
    }
  })

  test('screens and categories are known', () => {
    for (const guide of MOTI_GUIDES) {
      expect(guide.screens.every(isMotiScreen), guide.id).toBe(true)
      expect(MOTI_CATEGORIES).toContain(guide.category)
    }
  })

  test('the catalog text ships in the native bundle without subscription selling words', () => {
    expect(findForbidden(JSON.stringify(MOTI_GUIDES))).toEqual([])
  })

  test('no guide sends an organizer to a subscription page', () => {
    expect(MOTI_GUIDES.filter((guide) => /abonament|preturi/.test(guide.destination.path))).toEqual(
      [],
    )
    for (const guide of MOTI_GUIDES.filter((g) => g.id.endsWith('.plan'))) {
      expect(guide.answer).toContain('gratuit')
      expect(guide.destination.path).toMatch(/\/stripe$/)
      expect(guide.platforms).toEqual(['web', 'native'])
    }
    expect(allowedGuide('coach.plan', 'COACH', 'native')?.id).toBe('coach.plan')
    expect(allowedGuide('club.plan', 'CLUB', 'web')?.id).toBe('club.plan')
  })

  test('a guide of the other role is never allowed', () => {
    expect(allowedGuide('club.coach-add', 'COACH', 'web')).toBeUndefined()
    expect(allowedGuide('coach.entrance-code', 'CLUB', 'web')).toBeUndefined()
    expect(allowedGuide('no.such-guide', 'CLUB', 'web')).toBeUndefined()
  })

  test('every screen of the portals gets three suggestions', () => {
    for (const role of ['COACH', 'CLUB'] as const) {
      for (const screen of ['dashboard', 'locations', 'attendance', 'other'] as const) {
        expect(suggestionsFor(screen, role, 'web').length, `${role} ${screen}`).toBe(3)
      }
    }
  })
})

describe('hide and delete guides open the list of the same offer', () => {
  test.each([
    ['CLUB', 'Șterg activitatea', '/club/activities'],
    ['COACH', 'cum ascund activitatea', '/coach/activities'],
    ['COACH', 'Șterg concursul', '/coach/competitions'],
    ['CLUB', 'sterg tabara', '/club/camps'],
    ['CLUB', 'sterg un curs', '/club/courses'],
  ] as const)('%s: %s → %s', (role, question, path) => {
    const result = matchLocally(question, visibleGuides(role, 'web'))
    expect(result.kind).toBe('match')
    if (result.kind === 'match') expect(result.guide.destination.path).toBe(path)
  })
})

test.each(['COACH', 'CLUB'] as const)(
  '%s: a location abroad opens the new location guide',
  (role) => {
    for (const question of [
      'Cum adaug o locație în străinătate?',
      'Vreau o locație în altă țară',
    ]) {
      const result = matchLocally(question, visibleGuides(role, 'web'))
      expect(result).toMatchObject({
        kind: 'match',
        guide: { id: `${role.toLowerCase()}.location-new` },
      })
    }
  },
)

describe('December 15 guides', () => {
  const offline = async () => ({ status: 'unavailable' as const })
  const ask = (role: 'COACH' | 'CLUB', question: string) =>
    answerWith(question, { role, platform: 'web', screen: 'dashboard' }, offline)

  test.each([
    ['COACH', 'Cum îmi fac un club?', 'coach.own-club'],
    ['COACH', 'Vreau să creez clubul propriu', 'coach.own-club'],
    ['COACH', 'Cum comut între antrenor și club?', 'coach.own-club'],
    ['COACH', 'Unde e Stripe pentru club?', 'coach.card-payments'],
    ['COACH', 'Am primit un link de la club', 'coach.join-club'],
    ['CLUB', 'Cum trimit un link de invitație unui antrenor?', 'club.coach-add'],
    ['COACH', 'Pot face un curs pentru adulți?', 'coach.offer-age'],
    ['CLUB', 'Unde pun vârsta maximă?', 'club.offer-age'],
    ['CLUB', 'Care e limita de vârstă la activitate?', 'club.offer-age'],
    ['CLUB', 'Cum trimit linkul de invitație pe WhatsApp?', 'club.coach-add'],
    ['CLUB', 'Pot trimite invitația prin SMS unui antrenor?', 'club.coach-add'],
    ['CLUB', 'Cum trec un antrenor din curs în altul la club?', 'club.coach-add'],
    ['CLUB', 'Cum revin la antrenor?', 'club.coach-view'],
    ['CLUB', 'Unde e panoul de antrenor?', 'club.coach-view'],
    ['CLUB', 'Cum comut înapoi pe antrenor?', 'club.coach-view'],
  ] as const)('%s: %s → %s', async (role, question, id) => {
    expect(await ask(role, question)).toMatchObject({ kind: 'guide', guide: { id } })
  })

  test.each([
    ['COACH', 'Cum îmi fac cont de club?', 'coach.own-club'],
    ['COACH', 'Cum trec între panoul de antrenor și cel de club?', 'coach.own-club'],
  ] as const)('%s: %s → %s', async (role, question, id) => {
    expect(await ask(role, question)).toMatchObject({ kind: 'guide', guide: { id } })
  })

  test.each([
    ['CLUB', 'Cum schimb un antrenor în club?'],
    ['CLUB', 'Cum trec un antrenor din curs în altul la club?'],
    ['COACH', 'Cum schimb un antrenor în club?'],
  ] as const)('%s: %s does not open the own club guide', async (role, question) => {
    const answer = await ask(role, question)
    expect(answer.kind === 'guide' ? answer.guide.id : answer.kind).not.toBe('coach.own-club')
  })

  test('a club account asking for its own club gets no coach guide', async () => {
    const answer = await ask('CLUB', 'Cum îmi fac un club?')
    expect(JSON.stringify(answer)).not.toContain('own-club')
  })

  test('own club guide is only for coaches and opens the form', () => {
    expect(allowedGuide('coach.own-club', 'COACH', 'native')?.destination.path).toBe(
      '/coach/club-nou',
    )
    expect(allowedGuide('coach.own-club', 'CLUB', 'web')).toBeUndefined()
  })

  test('the club guide names the invitation link rules', () => {
    const steps = allowedGuide('club.coach-add', 'CLUB', 'web')?.steps.join(' ') ?? ''
    expect(steps).toContain('„Creează link de invitație”')
    expect(steps).toContain('o singură dată, timp de 14 zile')
    expect(steps).toContain('WhatsApp, SMS sau email')
    expect(steps).toContain('unde există; altfel mesajul se copiază')
  })

  test.each([
    ['CLUB', 'Trimit un anunț pe WhatsApp'],
    ['CLUB', 'Pot trimite SMS părinților?'],
    ['CLUB', 'Pot trimite linkul cursului pe WhatsApp părinților?'],
    ['COACH', 'Pot trimite linkul cursului pe WhatsApp părinților?'],
    ['COACH', 'Trimit invitația prin SMS'],
    ['COACH', 'Cum trimit linkul pe WhatsApp?'],
    ['CLUB', 'Cum trimit linkul pe WhatsApp?'],
    ['CLUB', 'Pot exporta invitațiile în Excel?'],
    ['CLUB', 'Pot trimite linkul de înscriere pe WhatsApp?'],
    ['CLUB', 'Trimit un link de plată pe WhatsApp'],
    ['CLUB', 'Trimit linkul locației pe WhatsApp'],
  ] as const)('%s: %s is still a missing feature', async (role, question) => {
    expect(await ask(role, question)).toMatchObject({ kind: 'none', missing: {} })
  })

  test.each([
    'Cum comut între antrenor și club?',
    'Cum trec între club și antrenor?',
    'Cum schimb între panoul de club și cel de antrenor?',
  ])(
    'CLUB: %s opens the switch guide, which says a club-only account cannot switch',
    async (question) => {
      const answer = await ask('CLUB', question)
      expect(answer).toMatchObject({ kind: 'guide', guide: { id: 'club.coach-view' } })
      if (answer.kind === 'guide') expect(answer.guide.answer).toContain('nu poate comuta')
    },
  )

  test.each([
    'Cum dau înapoi accesul unui antrenor?',
    'Cum revine un antrenor eliminat?',
    'Cum trec un antrenor de la un curs la altul?',
  ])('CLUB: %s does not open the way back to the coach panel', async (question) => {
    const answer = await ask('CLUB', question)
    expect(answer.kind === 'guide' ? answer.guide.id : answer.kind).not.toBe('club.coach-view')
  })

  test('COACH: moving a coach between courses does not open the own club guide', async () => {
    const answer = await ask('COACH', 'Cum trec un antrenor din curs în altul la club?')
    expect(answer.kind === 'guide' ? answer.guide.id : answer.kind).not.toBe('coach.own-club')
  })

  test('only club accounts get the way back to the coach panel', () => {
    expect(allowedGuide('club.coach-view', 'CLUB', 'web')?.destination.path).toBe('/club')
    expect(allowedGuide('club.coach-view', 'COACH', 'web')).toBeUndefined()
  })

  test('the age guide states 0–99, empty maximum and the camp limit', () => {
    for (const id of ['coach.offer-age', 'club.offer-age']) {
      const text = JSON.stringify(
        allowedGuide(id, id.startsWith('coach') ? 'COACH' : 'CLUB', 'web'),
      )
      expect(text).toContain('între 0 și 99')
      expect(text).toContain('fără limită')
      expect(text).toContain('25 de ani')
    }
  })

  test.each(
    (['CLUB', 'COACH'] as const).flatMap((role) =>
      [
        'Ce zic părinții de tabăra mea?',
        'Unde văd recenziile?',
        'Cum ascund o părere?',
        'Unde văd feedback-ul de la părinți?',
        'Ce note mi-au dat părinții la curs? Unde văd părerile?',
      ].map((question) => [role, question] as const),
    ),
  )('%s: %s opens the feedback guide', async (role, question) => {
    expect(await ask(role, question)).toMatchObject({
      kind: 'guide',
      guide: { id: `${role.toLowerCase()}.feedback` },
    })
  })

  test.each(
    (['CLUB', 'COACH'] as const).flatMap((role) =>
      [
        'Cum am rating Stripe?',
        'Cum fac review la prezență?',
        'Cum scriu un anunț cu feedback pentru părinți?',
        'Ce părere ai despre prețul cursului?',
        'Stripe îmi cere review la cont',
        'De ce e contul Stripe în review?',
        'Vreau un review la cont',
        'Am un feedback la aplicație',
        'Cum trimit feedback echipei Motion?',
        'Cum trimit părerea mea despre aplicație?',
        'Părerea mea: aplicația e lentă',
        'Cum dau feedback unui copil?',
        'Vreau să las un feedback părintelui',
        'Ce cred părinții despre prețuri?',
        'Cum las o recenzie?',
        'Ce părere ai despre aplicație?',
      ].map((question) => [role, question] as const),
    ),
  )('%s: %s does not open the feedback guide', async (role, question) => {
    expect(JSON.stringify(await ask(role, question))).not.toContain('.feedback')
  })

  test.each(['CLUB', 'COACH'] as const)(
    '%s: a Stripe rating question keeps card payments',
    async (role) => {
      expect(await ask(role, 'Cum am rating Stripe?')).toMatchObject({
        kind: 'guide',
        guide: { id: `${role.toLowerCase()}.card-payments` },
      })
    },
  )

  test('the feedback guide uses the screen texts and opens Păreri', () => {
    for (const role of ['COACH', 'CLUB'] as const) {
      const portal = role.toLowerCase()
      const guide = allowedGuide(`${portal}.feedback`, role, 'web')
      const text = `${guide?.answer} ${guide?.steps.join(' ')}`
      for (const label of [
        '„Organizare”',
        '„Păreri”',
        '„Vezi toate”',
        '„Ascunde”',
        '„Afișează din nou”',
        '„Arată părerile ascunse”',
        'nu mai intră în medie',
      ])
        expect(text, role).toContain(label)
      expect(guide?.destination.path).toBe(`/${portal}/pareri`)
    }
  })

  test.each([
    ['/coach/pareri', 'feedback'],
    ['/club/pareri/curs/abc', 'feedback'],
  ] as const)('%s is the feedback screen', (path, screen) => {
    expect(screenForPath(path)).toBe(screen)
  })

  test.each([
    ['CLUB', 'De ce a fost respins clubul meu?', 'club.club-rejected'],
    ['CLUB', 'Ce fac dacă mi-a fost retrasă aprobarea clubului?', 'club.club-rejected'],
    ['CLUB', 'Cum retrimit clubul la verificare?', 'club.club-rejected'],
    ['CLUB', 'Unde văd motivul respingerii?', 'club.club-rejected'],
    ['COACH', 'De ce a fost respins clubul meu?', 'coach.own-club'],
    ['COACH', 'Cum retrimit clubul la verificare?', 'coach.own-club'],
  ] as const)('%s: %s → %s', async (role, question, id) => {
    expect(await ask(role, question)).toMatchObject({ kind: 'guide', guide: { id } })
  })

  test.each(
    (['CLUB', 'COACH'] as const).flatMap((role) =>
      [
        'Plata a fost respinsă',
        'Cardul a fost respins',
        'Cererea de înscriere a fost respinsă',
        'Antrenorul a fost respins',
        'De ce a fost respinsă plata cu cardul?',
        'Stripe a respins verificarea clubului',
        'Invitația clubului a fost respinsă',
        'Am retras cursul din club, mai apare?',
        'Cum retrag oferta clubului?',
        'Un părinte și-a retras copilul din club',
        'Cum resping o cerere de înscriere?',
      ].map((question) => [role, question] as const),
    ),
  )('%s: %s does not open a rejected club guide', async (role, question) => {
    const answer = await ask(role, question)
    expect(JSON.stringify(answer)).not.toContain('club-rejected')
    expect(answer.kind === 'guide' ? answer.guide.id : answer.kind).not.toBe('coach.own-club')
  })

  test.each(['CLUB', 'COACH'] as const)(
    '%s: a rejected card payment still opens card payments',
    async (role) => {
      expect(await ask(role, 'De ce a fost respinsă plata cu cardul?')).toMatchObject({
        kind: 'guide',
        guide: { id: `${role.toLowerCase()}.card-payments` },
      })
    },
  )

  test('the rejected club guide uses the screen texts and keeps existing enrollments', () => {
    const guide = allowedGuide('club.club-rejected', 'CLUB', 'web')
    const text = `${guide?.answer} ${guide?.steps.join(' ')}`
    for (const label of [
      '„Clubul tău a fost respins”',
      '„Aprobarea clubului a fost retrasă”',
      '„Motiv”',
      '„Corectează profilul clubului”',
      '„Retrimite la verificare”',
      '„Clubul a fost retrimis la verificare.”',
      '„Clubul tău așteaptă aprobarea”',
      'înscrierile existente rămân',
    ])
      expect(text).toContain(label)
    expect(guide?.destination.path).toBe('/club/profile')
    expect(allowedGuide('club.club-rejected', 'COACH', 'web')).toBeUndefined()
    expect(allowedGuide('coach.own-club', 'COACH', 'web')?.steps.join(' ')).toContain(
      '„Retrimite la verificare”',
    )
  })

  test.each(
    (['CLUB', 'COACH'] as const).flatMap((role) =>
      [
        'De ce nu pot părinții plăti cu cardul?',
        'Părinții nu pot plăti cu cardul la tabără',
        'Cardul apare indisponibil la reînnoire',
      ].map((question) => [role, question] as const),
    ),
  )('%s: %s opens card payments', async (role, question) => {
    expect(await ask(role, question)).toMatchObject({
      kind: 'guide',
      guide: { id: `${role.toLowerCase()}.card-payments` },
    })
  })

  test('card payments says parents cannot pick the card before Stripe is connected', () => {
    for (const role of ['COACH', 'CLUB'] as const) {
      const steps =
        allowedGuide(`${role.toLowerCase()}.card-payments`, role, 'web')?.steps.join(' ') ?? ''
      expect(steps, role).toContain('nu pot alege „Card bancar” la cursuri, activități și tabere')
      expect(steps, role).toContain('nici la înscriere, nici când cumpără ședințe noi')
      expect(steps, role).toContain('organizatorul nu primește încă plăți cu cardul')
    }
  })

  test('no guide mentions a Motion subscription in its answer or steps', () => {
    for (const guide of MOTI_GUIDES) {
      expect(`${guide.answer} ${guide.steps.join(' ')}`, guide.id).not.toMatch(/abonament/i)
    }
  })
})

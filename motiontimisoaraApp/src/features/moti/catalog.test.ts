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
import { matchLocally } from './match'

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

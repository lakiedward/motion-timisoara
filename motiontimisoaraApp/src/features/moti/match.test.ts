import { describe, expect, test } from 'vitest'

import { visibleGuides } from '../../../../supabase/functions/_shared/moti/catalog'
import { LUNA_QUESTIONS } from './luna-questions'
import { matchLocally, normalize, tokens } from './match'

function localIds(question: string, role: 'COACH' | 'CLUB') {
  const result = matchLocally(question, visibleGuides(role, 'web'))
  if (result.kind === 'match') return { confident: true, ids: [result.guide.id] }
  if (result.kind === 'candidates') return { confident: false, ids: result.guides.map((g) => g.id) }
  return { confident: false, ids: [] }
}

describe('local Moti search', () => {
  test('normalize removes diacritics, both comma and cedilla forms', () => {
    expect(normalize('Ședință, Țară, Şcoală, ţintă!')).toBe('sedinta tara scoala tinta')
  })

  test('stop words and generic words do not count', () => {
    expect(tokens('Cum pot să fac pentru copii')).toEqual([])
  })

  test('answers the plan example without AI', () => {
    expect(localIds('Unde pun piscina nouă?', 'CLUB')).toEqual({
      confident: true,
      ids: ['club.location-new'],
    })
  })

  test('the same question without diacritics gets the same guide', () => {
    expect(localIds('unde pun piscina noua', 'CLUB').ids[0]).toBe('club.location-new')
    expect(localIds('Cum fac prezența?', 'COACH')).toEqual(localIds('cum fac prezenta', 'COACH'))
  })

  test('every Luna question with a guide finds it locally, at least as a choice', () => {
    const missed = LUNA_QUESTIONS.filter(({ expected }) => expected.includes('.')).filter(
      ({ question, role, expected }) => !localIds(question, role).ids.includes(expected),
    )
    expect(missed.map((q) => q.question)).toEqual([])
  })

  test('most Luna questions are answered locally with no server call', () => {
    const confident = LUNA_QUESTIONS.filter(
      ({ question, role, expected }) =>
        localIds(question, role).confident && localIds(question, role).ids[0] === expected,
    )
    expect(confident.length).toBeGreaterThanOrEqual(28)
  })

  test('a guide of the other role is never offered', () => {
    expect(localIds('cum adaug un antrenor', 'COACH').ids).not.toContain('club.coach-add')
    const native = matchLocally('abonament plan cont', visibleGuides('CLUB', 'native'))
    expect(native.kind === 'match' && native.guide.id === 'coach.plan').toBe(false)
  })

  test('the free account answer is offered on web and native', () => {
    for (const platform of ['web', 'native'] as const) {
      const found = matchLocally('cat costa contul', visibleGuides('COACH', platform))
      expect(found.kind === 'match' && found.guide.id).toBe('coach.plan')
    }
  })

  test('an empty or meaningless question has no answer', () => {
    expect(matchLocally('???', visibleGuides('COACH', 'web')).kind).toBe('none')
  })
})

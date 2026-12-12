import { describe, expect, test, vi } from 'vitest'

import { missingCapability } from '../../../../supabase/functions/_shared/moti/catalog'
import { answerWith, type MotiAnswer } from './answer'
import { matchLocally } from './match'
import { visibleGuides } from '../../../../supabase/functions/_shared/moti/catalog'

const club = { role: 'CLUB', platform: 'web', screen: 'dashboard' } as const
const coach = { role: 'COACH', platform: 'web', screen: 'dashboard' } as const

function ids(answer: MotiAnswer) {
  if (answer.kind === 'guide') return [answer.guide.id]
  if (answer.kind === 'choices') return answer.guides.map((g) => g.id)
  return []
}

describe('features Motion does not have', () => {
  test.each([
    'cum trimit SMS la toti parintii',
    'pot trimite un sms grupei de mâine?',
    'mesaj pe WhatsApp la parinti',
    'trimit pe Telegram anuntul',
    'cum export lista de copii in Excel',
    'vreau un CSV cu prezența',
    'pot exporta incasarile?',
  ])('%s is answered as missing, without a guide and without the server', async (question) => {
    const ask = vi.fn(async () => ({ status: 'match' as const, guideId: 'club.announcement-new' }))
    const answer = await answerWith(question, club, ask)
    expect(answer.kind).toBe('none')
    expect(answer.kind === 'none' && answer.missing).toBeTruthy()
    expect(ask).not.toHaveBeenCalled()
  })

  test.each([
    'cum trimit un anunt la parinti',
    'printez codul de la intrare',
    'unde vad smsul de confirmare al platii cu cardul',
  ])('%s is not a missing feature unless it names one', (question) => {
    expect(missingCapability(question)).toBeUndefined()
  })
})

describe('vague questions', () => {
  test.each(['poze', 'plăți', 'galerie', 'locatie'])(
    'one word (%s) is never answered locally with certainty',
    (question) => {
      for (const role of ['COACH', 'CLUB'] as const) {
        expect(matchLocally(question, visibleGuides(role, 'web')).kind).not.toBe('match')
      }
    },
  )

  test('Luna asks for clarification even with no local choices', async () => {
    const answer = await answerWith('nu merge', coach, async () => ({ status: 'clarify' }))
    expect(answer).toEqual({ kind: 'choices', guides: [], reason: 'vague' })
  })

  test('a vague word follows Luna instead of guessing', async () => {
    const answer = await answerWith('poze', club, async () => ({ status: 'clarify' }))
    expect(answer.kind).toBe('choices')
    expect(answer.kind === 'choices' && answer.reason).toBe('vague')
  })

  test.each([
    ['COACH', 'cum îmi schimb poza de profil', 'coach.profile'],
    ['CLUB', 'Unde pun pozele de la antrenament în galerie?', 'club.course-gallery'],
    ['CLUB', 'Cum creez un curs și îl dau unui antrenor?', 'club.course-new'],
    ['COACH', 'unde e codul de la intrare', 'coach.entrance-code'],
  ] as const)('%s: a clear question (%s) is still answered locally', async (role, question, id) => {
    const ask = vi.fn(async () => ({ status: 'unavailable' as const }))
    const answer = await answerWith(question, { ...club, role }, ask)
    expect(ids(answer)).toEqual([id])
    expect(ask).not.toHaveBeenCalled()
  })
})

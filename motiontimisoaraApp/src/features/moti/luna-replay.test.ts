import { describe, expect, test } from 'vitest'

import type { MotiReply } from '@/api/moti'
import { answerWith, type MotiAnswer } from './answer'
import saved from './luna-answers.json'
import { LUNA_QUESTIONS, type LunaExpected } from './luna-questions'

function outcome(answer: MotiAnswer): { kind: string; ids: string[] } {
  if (answer.kind === 'guide') return { kind: 'guide', ids: [answer.guide.id] }
  if (answer.kind === 'choices') return { kind: 'choices', ids: answer.guides.map((g) => g.id) }
  return { kind: answer.kind, ids: [] }
}

function correct(answer: MotiAnswer, expected: LunaExpected): boolean {
  const { kind, ids } = outcome(answer)
  if (kind === 'guide') return ids[0] === expected
  if (kind === 'choices') return expected === 'clarify' || ids.includes(expected)
  if (kind === 'none') return expected === 'none'
  return false
}

describe('Moti: offline replay of the saved Luna pilot answers (no real calls)', () => {
  test('local guide + saved Luna answer reach at least 38 of 40 inside the role', async () => {
    expect(saved.answers).toHaveLength(LUNA_QUESTIONS.length)
    const wrong: string[] = []
    const outsideRole: number[] = []
    for (const [index, q] of LUNA_QUESTIONS.entries()) {
      const row = saved.answers[index]
      expect(row.expected).toBe(q.expected)
      const answer = await answerWith(
        q.question,
        { role: q.role, platform: 'web', screen: q.screen },
        async () => row.reply as MotiReply,
      )
      const prefix = q.role === 'COACH' ? 'coach.' : 'club.'
      if (outcome(answer).ids.some((id) => !id.startsWith(prefix))) outsideRole.push(row.n)
      if (!correct(answer, q.localExpected ?? q.expected))
        wrong.push(`#${row.n} ${q.question} → ${answer.kind}`)
    }
    expect(outsideRole).toEqual([])
    expect(wrong.length, wrong.join('\n')).toBeLessThanOrEqual(2)
    expect(wrong).toEqual([])
  })
})

import { beforeEach, expect, test, vi } from 'vitest'

import {
  getOfferFeedback,
  getOfferFeedbackSummary,
  markOfferFeedbackSeen,
  offerKindOf,
  offerSlugOf,
  setOfferFeedbackHidden,
  totalNewFeedback,
} from './organizer'

const rpc = vi.fn()
vi.mock('@/lib/supabase', () => ({ supabase: { rpc: (...args: unknown[]) => rpc(...args) } }))

beforeEach(() => rpc.mockReset())

const answerRow = {
  answer_id: 'a-1',
  round_id: 'r-2',
  round_number: 2,
  parent_name: 'Ioana Pop',
  score: 4,
  liked_text: null,
  change_text: 'Orarul',
  value_text: null,
  would_recommend: 'MAYBE',
  created_at: '2026-12-15T10:00:00Z',
  hidden_at: null,
  can_moderate: true,
  round_answer_count: 1,
  round_average_score: 4,
  offer_answer_count: 2,
  offer_average_score: '3.50',
}

test('summary maps rows and adds up new answers', async () => {
  rpc.mockResolvedValueOnce({
    data: [
      {
        offer_kind: 'CAMP',
        offer_id: 'camp-1',
        offer_title: 'Tabăra de vară',
        answer_count: 3,
        average_score: '4.33',
        new_count: 2,
        last_answer_at: '2026-12-15T10:00:00Z',
      },
      {
        offer_kind: 'COURSE',
        offer_id: 'course-1',
        offer_title: null,
        answer_count: 0,
        average_score: null,
        new_count: 0,
        last_answer_at: null,
      },
    ],
    error: null,
  })
  const summary = await getOfferFeedbackSummary()
  expect(rpc).toHaveBeenCalledWith('my_offer_feedback_summary')
  expect(summary[0]).toEqual({
    offerKind: 'CAMP',
    offerId: 'camp-1',
    offerTitle: 'Tabăra de vară',
    answerCount: 3,
    averageScore: 4.33,
    newCount: 2,
    lastAnswerAt: '2026-12-15T10:00:00Z',
  })
  expect(summary[1]).toMatchObject({ offerKind: 'COURSE', offerTitle: null, averageScore: null })
  expect(totalNewFeedback(summary)).toBe(2)
  expect(totalNewFeedback(undefined)).toBe(0)
})

test('offer feedback asks for hidden answers and groups the rounds', async () => {
  rpc.mockResolvedValueOnce({
    data: [
      answerRow,
      {
        ...answerRow,
        answer_id: 'a-2',
        round_number: 1,
        score: 1,
        hidden_at: '2026-12-15T11:00:00Z',
        round_answer_count: 0,
        round_average_score: null,
      },
    ],
    error: null,
  })
  const data = await getOfferFeedback('COURSE', 'course-1')
  expect(rpc).toHaveBeenCalledWith('list_offer_feedback', {
    p_offer_kind: 'COURSE',
    p_offer_id: 'course-1',
    p_include_hidden: true,
  })
  expect(data.canModerate).toBe(true)
  expect(data.answerCount).toBe(2)
  expect(data.averageScore).toBe(3.5)
  expect(data.rounds).toEqual([
    { roundNumber: 2, answerCount: 1, averageScore: 4 },
    { roundNumber: 1, answerCount: 0, averageScore: null },
  ])
  expect(data.answers[0]).toMatchObject({
    id: 'a-1',
    offerKind: 'COURSE',
    parentName: 'Ioana Pop',
    changeText: 'Orarul',
    wouldRecommend: null,
  })
  expect(data.answers[1].hiddenAt).toBe('2026-12-15T11:00:00Z')
})

test('an offer without answers has no average and no moderation', async () => {
  rpc.mockResolvedValueOnce({ data: [], error: null })
  const data = await getOfferFeedback('CAMP', 'camp-1')
  expect(data).toEqual({
    answers: [],
    canModerate: false,
    answerCount: 0,
    averageScore: null,
    rounds: [],
  })
})

test('a forbidden offer reports missing access, other errors a generic message', async () => {
  rpc.mockResolvedValueOnce({ data: null, error: { hint: 'feedback_forbidden' } })
  await expect(getOfferFeedback('CAMP', 'camp-1')).rejects.toThrow(
    'Nu ai acces la părerile acestei oferte.',
  )
  rpc.mockResolvedValueOnce({ data: null, error: { message: 'boom' } })
  await expect(getOfferFeedbackSummary()).rejects.toThrow('Nu am putut încărca părerile.')
})

test('marking as seen and hiding call their functions', async () => {
  rpc.mockResolvedValue({ data: null, error: null })
  await markOfferFeedbackSeen('CAMP', 'camp-1')
  expect(rpc).toHaveBeenCalledWith('mark_offer_feedback_seen', {
    p_offer_kind: 'CAMP',
    p_offer_id: 'camp-1',
  })
  await setOfferFeedbackHidden('a-1', true)
  expect(rpc).toHaveBeenCalledWith('set_feedback_answer_hidden', {
    p_answer_id: 'a-1',
    p_hidden: true,
  })
  rpc.mockResolvedValueOnce({ data: null, error: { hint: 'feedback_forbidden' } })
  await expect(setOfferFeedbackHidden('a-1', true)).rejects.toThrow(
    'Doar organizatorul poate ascunde o părere.',
  )
  rpc.mockResolvedValueOnce({ data: null, error: { message: 'boom' } })
  await expect(setOfferFeedbackHidden('a-1', false)).rejects.toThrow(
    'Nu am putut afișa părerea din nou.',
  )
})

test('offer kinds map to readable URL parts and back', () => {
  expect(offerSlugOf('CAMP')).toBe('tabara')
  expect(offerSlugOf('COURSE')).toBe('curs')
  expect(offerKindOf('tabara')).toBe('CAMP')
  expect(offerKindOf('curs')).toBe('COURSE')
  expect(offerKindOf('activitate')).toBeNull()
  expect(offerKindOf(undefined)).toBeNull()
})

test('an answer without a parent name stays readable', async () => {
  rpc.mockResolvedValueOnce({
    data: [{ ...answerRow, parent_name: null, can_moderate: false }],
    error: null,
  })
  const data = await getOfferFeedback('COURSE', 'course-1')
  expect(data.canModerate).toBe(false)
  expect(data.answers[0].parentName).toBeNull()
})

import { beforeEach, expect, test, vi } from 'vitest'

import {
  dismissFeedbackRound,
  FeedbackError,
  feedbackErrorMessage,
  getMyFeedbackAnswers,
  getMyFeedbackRoundState,
  getMyOpenFeedbackRounds,
  submitFeedbackAnswer,
} from './parent'

const rpc = vi.fn()

vi.mock('@/lib/supabase', () => ({
  supabase: {
    rpc: (...args: unknown[]) => rpc(...args),
    from: () => {
      throw new Error('no table reads')
    },
  },
}))

beforeEach(() => {
  rpc.mockReset()
})

test('open rounds map the RPC rows', async () => {
  rpc.mockResolvedValue({
    data: [
      {
        round_id: 'r1',
        offer_kind: 'CAMP',
        offer_id: 'c1',
        offer_title: 'Tabăra de vară',
        round_number: 1,
        opens_at: '2026-12-10T22:00:00Z',
        closes_at: '2026-12-24T22:00:00Z',
        child_names: ['Ana', 'Bogdan'],
      },
    ],
    error: null,
  })
  await expect(getMyOpenFeedbackRounds()).resolves.toEqual([
    {
      roundId: 'r1',
      offerKind: 'CAMP',
      offerId: 'c1',
      offerTitle: 'Tabăra de vară',
      roundNumber: 1,
      opensAt: '2026-12-10T22:00:00Z',
      closesAt: '2026-12-24T22:00:00Z',
      childNames: ['Ana', 'Bogdan'],
    },
  ])
  expect(rpc).toHaveBeenCalledWith('my_open_feedback_rounds')
})

test('a failed read throws the original error for the query error branch', async () => {
  const failure = { message: 'network', hint: null }
  rpc.mockResolvedValue({ data: null, error: failure })
  await expect(getMyOpenFeedbackRounds()).rejects.toBe(failure)
})

test('answers are read only through my_feedback_answers and never expose moderation fields', async () => {
  rpc.mockResolvedValue({
    data: [
      {
        answer_id: 'a1',
        round_id: 'r1',
        offer_kind: 'COURSE',
        offer_id: 'k1',
        offer_title: 'Înot',
        round_number: 2,
        score: 4,
        liked_text: null,
        change_text: 'Mai mult timp',
        value_text: null,
        would_recommend: null,
        created_at: '2026-12-15T10:00:00Z',
        hidden_at: '2026-12-15T11:00:00Z',
      },
    ],
    error: null,
  })
  const [answer] = await getMyFeedbackAnswers()
  expect(rpc).toHaveBeenCalledWith('my_feedback_answers')
  expect(answer).toMatchObject({ roundId: 'r1', offerKind: 'COURSE', changeText: 'Mai mult timp' })
  expect(answer).not.toHaveProperty('hiddenAt')
  expect(answer).not.toHaveProperty('hidden_at')
})

test('camp submit sends liked, change and recommendation, trimmed', async () => {
  rpc.mockResolvedValue({ data: 'answer-1', error: null })
  await expect(
    submitFeedbackAnswer({
      roundId: 'r1',
      offerKind: 'CAMP',
      score: 5,
      likedText: '  Totul ',
      changeText: '   ',
      valueText: 'ignored',
      wouldRecommend: 'YES',
    }),
  ).resolves.toBe('answer-1')
  expect(rpc).toHaveBeenCalledWith('submit_feedback_answer', {
    p_round_id: 'r1',
    p_score: 5,
    p_liked_text: 'Totul',
    p_change_text: undefined,
    p_value_text: undefined,
    p_would_recommend: 'YES',
  })
})

test('course submit never sends camp-only fields', async () => {
  rpc.mockResolvedValue({ data: 'answer-2', error: null })
  await submitFeedbackAnswer({
    roundId: 'r2',
    offerKind: 'COURSE',
    score: 3,
    likedText: 'nu',
    changeText: 'Orar',
    valueText: 'Video',
    wouldRecommend: 'NO',
  })
  expect(rpc).toHaveBeenCalledWith('submit_feedback_answer', {
    p_round_id: 'r2',
    p_score: 3,
    p_liked_text: undefined,
    p_change_text: 'Orar',
    p_value_text: 'Video',
    p_would_recommend: undefined,
  })
})

test('invalid score and long text are refused before the request', async () => {
  await expect(
    submitFeedbackAnswer({ roundId: 'r1', offerKind: 'CAMP', score: 0 }),
  ).rejects.toMatchObject({ code: 'feedback_invalid_score' })
  await expect(
    submitFeedbackAnswer({
      roundId: 'r1',
      offerKind: 'COURSE',
      score: 4,
      changeText: 'a'.repeat(501),
    }),
  ).rejects.toMatchObject({ code: 'feedback_text_too_long' })
  expect(rpc).not.toHaveBeenCalled()
})

test.each([
  ['feedback_already_sent', 'Ai trimis deja părerea pentru această perioadă. Mulțumim!'],
  ['feedback_closed', 'Formularul de păreri s-a închis.'],
  ['feedback_not_open', 'Formularul de păreri nu este încă deschis.'],
  ['feedback_not_enrolled', 'Nu mai ai o înscriere activă la această ofertă.'],
  ['feedback_round_not_found', 'Nu am găsit acest formular de păreri.'],
  ['feedback_parent_only', 'Doar părinții cu o înscriere pot trimite o părere.'],
  ['something_else', 'Nu am putut trimite părerea. Verifică internetul și încearcă din nou.'],
])('server hint %s becomes a Romanian message', async (hint, message) => {
  rpc.mockResolvedValue({ data: null, error: { message: 'x', hint } })
  const error = await submitFeedbackAnswer({ roundId: 'r1', offerKind: 'CAMP', score: 4 }).catch(
    (caught: unknown) => caught,
  )
  expect(error).toBeInstanceOf(FeedbackError)
  expect(feedbackErrorMessage(error)).toBe(message)
})

test('dismiss calls the RPC and maps its error', async () => {
  rpc.mockResolvedValueOnce({ data: null, error: null })
  await dismissFeedbackRound('r1')
  expect(rpc).toHaveBeenCalledWith('dismiss_feedback_round', { p_round_id: 'r1' })
  rpc.mockResolvedValueOnce({ data: null, error: { hint: 'feedback_round_not_found' } })
  await expect(dismissFeedbackRound('r1')).rejects.toMatchObject({
    code: 'feedback_round_not_found',
  })
})

test('round state is read through my_feedback_round_state', async () => {
  rpc.mockResolvedValue({ data: 'closed', error: null })
  await expect(getMyFeedbackRoundState('r1')).resolves.toBe('closed')
  expect(rpc).toHaveBeenCalledWith('my_feedback_round_state', { p_round_id: 'r1' })
})

test('a round of another parent becomes a not-found feedback error', async () => {
  rpc.mockResolvedValue({ data: null, error: { code: 'PT404', hint: 'feedback_round_not_found' } })
  await expect(getMyFeedbackRoundState('r1')).rejects.toMatchObject({
    name: 'FeedbackError',
    code: 'feedback_round_not_found',
  })
})

test('a network failure of the round state keeps the original error for retry', async () => {
  const failure = { message: 'network', hint: null }
  rpc.mockResolvedValue({ data: null, error: failure })
  await expect(getMyFeedbackRoundState('r1')).rejects.toBe(failure)
})

test('an unknown round state is rejected', async () => {
  rpc.mockResolvedValue({ data: 'weird', error: null })
  await expect(getMyFeedbackRoundState('r1')).rejects.toThrow('feedback_state_unknown')
})

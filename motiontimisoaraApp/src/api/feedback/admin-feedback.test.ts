import { beforeEach, expect, test, vi } from 'vitest'

import {
  ADMIN_FEEDBACK_PAGE_SIZE,
  deleteAdminFeedbackAnswer,
  getAdminFeedback,
  setAdminFeedbackHidden,
} from './admin-feedback'

const rpc = vi.fn()
vi.mock('@/lib/supabase', () => ({ supabase: { rpc: (...args: unknown[]) => rpc(...args) } }))

beforeEach(() => rpc.mockReset())

const row = {
  answer_id: 'a-1',
  round_id: 'r-1',
  round_number: 2,
  offer_kind: 'COURSE',
  offer_id: 'course-1',
  offer_title: 'Curs de înot',
  club_id: null,
  club_name: null,
  parent_id: 'p-1',
  parent_name: 'Ioana Pop',
  score: 2,
  liked_text: null,
  change_text: 'Orarul',
  value_text: null,
  would_recommend: 'MAYBE',
  created_at: '2026-12-15T10:00:00Z',
  hidden_at: null,
  hidden_by_name: null,
}

test('reads the first page with no filters', async () => {
  rpc.mockResolvedValue({ data: [row], error: null })
  const rows = await getAdminFeedback()
  expect(rpc).toHaveBeenCalledWith('admin_feedback_answers', {
    p_query: undefined,
    p_offer_kind: undefined,
    p_hidden_only: false,
    p_max_score: undefined,
    p_before: undefined,
    p_before_id: undefined,
    p_limit: ADMIN_FEEDBACK_PAGE_SIZE,
  })
  expect(rows).toEqual([
    {
      id: 'a-1',
      roundNumber: 2,
      offerKind: 'COURSE',
      offerId: 'course-1',
      offerTitle: 'Curs de înot',
      clubId: null,
      clubName: null,
      parentId: 'p-1',
      parentName: 'Ioana Pop',
      score: 2,
      likedText: null,
      changeText: 'Orarul',
      valueText: null,
      wouldRecommend: null,
      createdAt: '2026-12-15T10:00:00Z',
      hiddenAt: null,
      hiddenByName: null,
    },
  ])
})

test('passes filters and the cursor', async () => {
  rpc.mockResolvedValue({ data: [], error: null })
  await getAdminFeedback(
    { query: '  pop ', offerKind: 'CAMP', hiddenOnly: true, maxScore: 2 },
    { createdAt: '2026-12-14T10:00:00Z', id: 'a-9' },
  )
  expect(rpc).toHaveBeenCalledWith('admin_feedback_answers', {
    p_query: 'pop',
    p_offer_kind: 'CAMP',
    p_hidden_only: true,
    p_max_score: 2,
    p_before: '2026-12-14T10:00:00Z',
    p_before_id: 'a-9',
    p_limit: ADMIN_FEEDBACK_PAGE_SIZE,
  })
})

test('errors are reported in Romanian', async () => {
  rpc.mockResolvedValue({ data: null, error: { message: 'denied' } })
  await expect(getAdminFeedback()).rejects.toThrow('Nu am putut încărca părerile.')
  await expect(setAdminFeedbackHidden('a-1', true)).rejects.toThrow('Nu am putut ascunde părerea.')
  await expect(setAdminFeedbackHidden('a-1', false)).rejects.toThrow('Nu am putut afișa părerea.')
  await expect(deleteAdminFeedbackAnswer('a-1')).rejects.toThrow('Nu am putut șterge părerea.')
})

test('moderation calls the 00173 RPCs', async () => {
  rpc.mockResolvedValue({ data: null, error: null })
  await setAdminFeedbackHidden('a-1', true)
  await deleteAdminFeedbackAnswer('a-1')
  expect(rpc).toHaveBeenNthCalledWith(1, 'set_feedback_answer_hidden', { p_answer_id: 'a-1', p_hidden: true })
  expect(rpc).toHaveBeenNthCalledWith(2, 'admin_delete_feedback_answer', { p_answer_id: 'a-1' })
})

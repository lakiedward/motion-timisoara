import { supabase } from '@/lib/supabase'

export const ADMIN_FEEDBACK_QUERY_KEY = ['admin-feedback'] as const
export const ADMIN_FEEDBACK_PAGE_SIZE = 25

export type FeedbackOfferKind = 'CAMP' | 'COURSE'
export type FeedbackRecommendation = 'YES' | 'NO' | 'UNSURE'

export type AdminFeedbackAnswer = {
  id: string
  roundNumber: number
  offerKind: FeedbackOfferKind
  offerId: string
  offerTitle: string | null
  clubId: string | null
  clubName: string | null
  parentId: string
  parentName: string
  score: number
  likedText: string | null
  changeText: string | null
  valueText: string | null
  wouldRecommend: FeedbackRecommendation | null
  createdAt: string
  hiddenAt: string | null
  hiddenByName: string | null
}

export type AdminFeedbackCursor = { createdAt: string; id: string }

export type AdminFeedbackFilters = {
  query?: string
  offerKind?: FeedbackOfferKind | null
  hiddenOnly?: boolean
  maxScore?: number | null
}

const RECOMMENDATIONS = new Set(['YES', 'NO', 'UNSURE'])

export async function getAdminFeedback(
  filters: AdminFeedbackFilters = {},
  before: AdminFeedbackCursor | null = null,
): Promise<AdminFeedbackAnswer[]> {
  const { data, error } = await supabase.rpc('admin_feedback_answers', {
    p_query: filters.query?.trim() || undefined,
    p_offer_kind: filters.offerKind ?? undefined,
    p_hidden_only: filters.hiddenOnly ?? false,
    p_max_score: filters.maxScore ?? undefined,
    p_before: before?.createdAt,
    p_before_id: before?.id,
    p_limit: ADMIN_FEEDBACK_PAGE_SIZE,
  })
  if (error) throw new Error('Nu am putut încărca părerile.', { cause: error })
  return (data ?? []).map((row) => ({
    id: row.answer_id,
    roundNumber: row.round_number,
    offerKind: row.offer_kind === 'CAMP' ? 'CAMP' : 'COURSE',
    offerId: row.offer_id,
    offerTitle: row.offer_title ?? null,
    clubId: row.club_id ?? null,
    clubName: row.club_name ?? null,
    parentId: row.parent_id,
    parentName: row.parent_name,
    score: row.score,
    likedText: row.liked_text ?? null,
    changeText: row.change_text ?? null,
    valueText: row.value_text ?? null,
    wouldRecommend: RECOMMENDATIONS.has(row.would_recommend ?? '')
      ? (row.would_recommend as FeedbackRecommendation)
      : null,
    createdAt: row.created_at,
    hiddenAt: row.hidden_at ?? null,
    hiddenByName: row.hidden_by_name ?? null,
  }))
}

export async function setAdminFeedbackHidden(answerId: string, hidden: boolean): Promise<void> {
  const { error } = await supabase.rpc('set_feedback_answer_hidden', {
    p_answer_id: answerId,
    p_hidden: hidden,
  })
  if (error) {
    throw new Error(hidden ? 'Nu am putut ascunde părerea.' : 'Nu am putut afișa părerea.', {
      cause: error,
    })
  }
}

export async function deleteAdminFeedbackAnswer(answerId: string): Promise<void> {
  const { error } = await supabase.rpc('admin_delete_feedback_answer', { p_answer_id: answerId })
  if (error) throw new Error('Nu am putut șterge părerea.', { cause: error })
}

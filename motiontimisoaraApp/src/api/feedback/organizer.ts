import { supabase } from '@/lib/supabase'
import type { FeedbackOfferKind, FeedbackRecommendation } from './admin-feedback'

export const ORGANIZER_FEEDBACK_QUERY_KEY = ['organizer-feedback'] as const
export const ORGANIZER_FEEDBACK_SUMMARY_KEY = [...ORGANIZER_FEEDBACK_QUERY_KEY, 'summary'] as const

export type OfferFeedbackSummary = {
  offerKind: FeedbackOfferKind
  offerId: string
  offerTitle: string | null
  answerCount: number
  averageScore: number | null
  newCount: number
  lastAnswerAt: string | null
}

export type OfferFeedbackAnswer = {
  id: string
  offerKind: FeedbackOfferKind
  roundNumber: number
  parentName: string | null
  score: number
  likedText: string | null
  changeText: string | null
  valueText: string | null
  wouldRecommend: FeedbackRecommendation | null
  createdAt: string
  hiddenAt: string | null
}

export type OfferFeedbackRound = {
  roundNumber: number
  answerCount: number
  averageScore: number | null
}

export type OfferFeedback = {
  answers: OfferFeedbackAnswer[]
  canModerate: boolean
  answerCount: number
  averageScore: number | null
  rounds: OfferFeedbackRound[]
}

const RECOMMENDATIONS = new Set(['YES', 'NO', 'UNSURE'])

function hintOf(error: unknown) {
  return error && typeof error === 'object' && 'hint' in error ? error.hint : null
}

function failure(error: unknown, fallback: string) {
  const message =
    hintOf(error) === 'feedback_forbidden' ? 'Nu ai acces la părerile acestei oferte.' : fallback
  return new Error(message, { cause: error })
}

function score(value: number | string | null | undefined) {
  if (value === null || value === undefined) return null
  const parsed = Number(value)
  return Number.isFinite(parsed) ? parsed : null
}

export function offerKindOf(value: string | null | undefined): FeedbackOfferKind | null {
  return value === 'tabara' ? 'CAMP' : value === 'curs' ? 'COURSE' : null
}

export function offerSlugOf(kind: FeedbackOfferKind) {
  return kind === 'CAMP' ? 'tabara' : 'curs'
}

export function totalNewFeedback(summary: OfferFeedbackSummary[] | undefined) {
  return (summary ?? []).reduce((sum, offer) => sum + offer.newCount, 0)
}

export async function getOfferFeedbackSummary(): Promise<OfferFeedbackSummary[]> {
  const { data, error } = await supabase.rpc('my_offer_feedback_summary')
  if (error) throw failure(error, 'Nu am putut încărca părerile.')
  return (data ?? []).map((row) => ({
    offerKind: row.offer_kind === 'CAMP' ? 'CAMP' : 'COURSE',
    offerId: row.offer_id,
    offerTitle: row.offer_title ?? null,
    answerCount: row.answer_count ?? 0,
    averageScore: score(row.average_score),
    newCount: row.new_count ?? 0,
    lastAnswerAt: row.last_answer_at ?? null,
  }))
}

export async function getOfferFeedback(
  offerKind: FeedbackOfferKind,
  offerId: string,
): Promise<OfferFeedback> {
  const { data, error } = await supabase.rpc('list_offer_feedback', {
    p_offer_kind: offerKind,
    p_offer_id: offerId,
    p_include_hidden: true,
  })
  if (error) throw failure(error, 'Nu am putut încărca părerile.')
  const rows = data ?? []
  const rounds = new Map<number, OfferFeedbackRound>()
  for (const row of rows) {
    if (!rounds.has(row.round_number))
      rounds.set(row.round_number, {
        roundNumber: row.round_number,
        answerCount: row.round_answer_count ?? 0,
        averageScore: score(row.round_average_score),
      })
  }
  return {
    answers: rows.map((row) => ({
      id: row.answer_id,
      offerKind,
      roundNumber: row.round_number,
      parentName: row.parent_name || null,
      score: row.score,
      likedText: row.liked_text ?? null,
      changeText: row.change_text ?? null,
      valueText: row.value_text ?? null,
      wouldRecommend: RECOMMENDATIONS.has(row.would_recommend ?? '')
        ? (row.would_recommend as FeedbackRecommendation)
        : null,
      createdAt: row.created_at,
      hiddenAt: row.hidden_at ?? null,
    })),
    canModerate: rows.some((row) => row.can_moderate),
    answerCount: rows[0]?.offer_answer_count ?? 0,
    averageScore: score(rows[0]?.offer_average_score),
    rounds: [...rounds.values()].sort((a, b) => b.roundNumber - a.roundNumber),
  }
}

export async function markOfferFeedbackSeen(
  offerKind: FeedbackOfferKind,
  offerId: string,
): Promise<void> {
  const { error } = await supabase.rpc('mark_offer_feedback_seen', {
    p_offer_kind: offerKind,
    p_offer_id: offerId,
  })
  if (error) throw failure(error, 'Nu am putut marca părerile ca văzute.')
}

export async function setOfferFeedbackHidden(answerId: string, hidden: boolean): Promise<void> {
  const { error } = await supabase.rpc('set_feedback_answer_hidden', {
    p_answer_id: answerId,
    p_hidden: hidden,
  })
  if (error)
    throw new Error(
      hintOf(error) === 'feedback_forbidden'
        ? 'Doar organizatorul poate ascunde o părere.'
        : hidden
          ? 'Nu am putut ascunde părerea.'
          : 'Nu am putut afișa părerea din nou.',
      { cause: error },
    )
}

import { supabase } from '@/lib/supabase'

export type FeedbackOfferKind = 'CAMP' | 'COURSE'
export type FeedbackRecommendation = 'YES' | 'NO' | 'UNSURE'

export const FEEDBACK_TEXT_MAX = 500

export interface FeedbackRound {
  roundId: string
  offerKind: FeedbackOfferKind
  offerId: string
  offerTitle: string
  roundNumber: number
  opensAt: string
  closesAt: string
  childNames: string[]
}

export interface FeedbackAnswer {
  answerId: string
  roundId: string
  offerKind: FeedbackOfferKind
  offerId: string
  offerTitle: string
  roundNumber: number
  score: number
  likedText: string | null
  changeText: string | null
  valueText: string | null
  wouldRecommend: FeedbackRecommendation | null
  createdAt: string
}

export interface FeedbackSubmission {
  roundId: string
  offerKind: FeedbackOfferKind
  score: number
  likedText?: string
  changeText?: string
  valueText?: string
  wouldRecommend?: FeedbackRecommendation | null
}

export type FeedbackErrorCode =
  | 'feedback_parent_only'
  | 'feedback_round_not_found'
  | 'feedback_already_sent'
  | 'feedback_not_open'
  | 'feedback_closed'
  | 'feedback_not_enrolled'
  | 'feedback_invalid_score'
  | 'feedback_text_too_long'
  | 'feedback_invalid_field'
  | 'unknown'

const MESSAGES: Record<FeedbackErrorCode, string> = {
  feedback_parent_only: 'Doar părinții cu o înscriere pot trimite o părere.',
  feedback_round_not_found: 'Nu am găsit acest formular de păreri.',
  feedback_already_sent: 'Ai trimis deja părerea pentru această perioadă. Mulțumim!',
  feedback_not_open: 'Formularul de păreri nu este încă deschis.',
  feedback_closed: 'Formularul de păreri s-a închis.',
  feedback_not_enrolled: 'Nu mai ai o înscriere activă la această ofertă.',
  feedback_invalid_score: 'Alege o notă de la 1 la 5.',
  feedback_text_too_long: `Fiecare răspuns poate avea cel mult ${FEEDBACK_TEXT_MAX} de caractere.`,
  feedback_invalid_field: 'Răspunsurile nu se potrivesc cu formularul. Reîncarcă pagina.',
  unknown: 'Nu am putut trimite părerea. Verifică internetul și încearcă din nou.',
}

export class FeedbackError extends Error {
  readonly code: FeedbackErrorCode

  constructor(code: FeedbackErrorCode) {
    super(MESSAGES[code])
    this.name = 'FeedbackError'
    this.code = code
  }
}

export function feedbackErrorCode(error: unknown): FeedbackErrorCode {
  const hint = error && typeof error === 'object' && 'hint' in error ? error.hint : null
  return typeof hint === 'string' && hint in MESSAGES && hint !== 'unknown'
    ? (hint as FeedbackErrorCode)
    : 'unknown'
}

export function feedbackErrorMessage(error: unknown): string {
  return error instanceof FeedbackError ? error.message : MESSAGES[feedbackErrorCode(error)]
}

function offerKind(value: string): FeedbackOfferKind {
  return value === 'CAMP' ? 'CAMP' : 'COURSE'
}

function recommendation(value: string | null): FeedbackRecommendation | null {
  return value === 'YES' || value === 'NO' || value === 'UNSURE' ? value : null
}

function optionalText(value: string | undefined): string | undefined {
  const trimmed = value?.trim()
  return trimmed ? trimmed : undefined
}

export async function getMyOpenFeedbackRounds(): Promise<FeedbackRound[]> {
  const { data, error } = await supabase.rpc('my_open_feedback_rounds')
  if (error) throw error
  return (data ?? []).map((row) => ({
    roundId: row.round_id,
    offerKind: offerKind(row.offer_kind),
    offerId: row.offer_id,
    offerTitle: row.offer_title ?? '',
    roundNumber: row.round_number,
    opensAt: row.opens_at,
    closesAt: row.closes_at,
    childNames: row.child_names ?? [],
  }))
}

export async function getMyFeedbackAnswers(): Promise<FeedbackAnswer[]> {
  const { data, error } = await supabase.rpc('my_feedback_answers')
  if (error) throw error
  return (data ?? []).map((row) => ({
    answerId: row.answer_id,
    roundId: row.round_id,
    offerKind: offerKind(row.offer_kind),
    offerId: row.offer_id,
    offerTitle: row.offer_title ?? '',
    roundNumber: row.round_number,
    score: row.score,
    likedText: row.liked_text ?? null,
    changeText: row.change_text ?? null,
    valueText: row.value_text ?? null,
    wouldRecommend: recommendation(row.would_recommend ?? null),
    createdAt: row.created_at,
  }))
}

export async function submitFeedbackAnswer(input: FeedbackSubmission): Promise<string> {
  if (!Number.isInteger(input.score) || input.score < 1 || input.score > 5)
    throw new FeedbackError('feedback_invalid_score')
  const camp = input.offerKind === 'CAMP'
  const texts = {
    p_liked_text: camp ? optionalText(input.likedText) : undefined,
    p_change_text: optionalText(input.changeText),
    p_value_text: camp ? undefined : optionalText(input.valueText),
  }
  if (Object.values(texts).some((text) => text && text.length > FEEDBACK_TEXT_MAX))
    throw new FeedbackError('feedback_text_too_long')
  const { data, error } = await supabase.rpc('submit_feedback_answer', {
    p_round_id: input.roundId,
    p_score: input.score,
    ...texts,
    p_would_recommend: camp && input.wouldRecommend ? input.wouldRecommend : undefined,
  })
  if (error) throw new FeedbackError(feedbackErrorCode(error))
  return data
}

export type FeedbackRoundState =
  | 'answered'
  | 'not_open'
  | 'closed'
  | 'not_enrolled'
  | 'dismissed'
  | 'open'

const ROUND_STATES: FeedbackRoundState[] = [
  'answered',
  'not_open',
  'closed',
  'not_enrolled',
  'dismissed',
  'open',
]

export async function getMyFeedbackRoundState(roundId: string): Promise<FeedbackRoundState> {
  const { data, error } = await supabase.rpc('my_feedback_round_state', { p_round_id: roundId })
  if (error) {
    const code = feedbackErrorCode(error)
    if (code === 'feedback_round_not_found' || code === 'feedback_parent_only')
      throw new FeedbackError(code)
    throw error
  }
  if (!ROUND_STATES.includes(data as FeedbackRoundState)) throw new Error('feedback_state_unknown')
  return data as FeedbackRoundState
}

export async function dismissFeedbackRound(roundId: string): Promise<void> {
  const { error } = await supabase.rpc('dismiss_feedback_round', { p_round_id: roundId })
  if (error) throw new FeedbackError(feedbackErrorCode(error))
}

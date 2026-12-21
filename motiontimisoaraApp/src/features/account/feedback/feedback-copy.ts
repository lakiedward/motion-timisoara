import type {
  FeedbackOfferKind,
  FeedbackRecommendation,
  FeedbackRound,
} from '@/api/feedback/parent'
import { formatShortDate } from '@/lib/panel-date'

export const FEEDBACK_ROUNDS_KEY = ['feedback-rounds'] as const
export const FEEDBACK_ANSWERS_KEY = ['feedback-answers'] as const

export type FeedbackTextField = 'likedText' | 'changeText' | 'valueText'

export interface FeedbackQuestions {
  score: string
  texts: { field: FeedbackTextField; label: string }[]
  recommend: string | null
}

export const FEEDBACK_QUESTIONS: Record<FeedbackOfferKind, FeedbackQuestions> = {
  CAMP: {
    score: 'Cât de mulțumit ești de tabără?',
    texts: [
      { field: 'likedText', label: 'Ce a fost cel mai bine?' },
      { field: 'changeText', label: 'Ce ai schimba?' },
    ],
    recommend: 'Ai recomanda tabăra unui prieten?',
  },
  COURSE: {
    score: 'Cum merge cursul pentru copilul tău?',
    texts: [
      { field: 'changeText', label: 'Ce ai schimba în bine la acest curs?' },
      {
        field: 'valueText',
        label: 'Cum am putea adăuga mai multă valoare (pentru tine sau pentru antrenor)?',
      },
    ],
    recommend: null,
  },
}

export const RECOMMEND_OPTIONS: { value: FeedbackRecommendation; label: string }[] = [
  { value: 'YES', label: 'Da' },
  { value: 'NO', label: 'Nu' },
  { value: 'UNSURE', label: 'Nu știu' },
]

export const FEEDBACK_PRIVACY_NOTE =
  'Organizatorul vede numele tău lângă răspuns, ca să te poată contacta. Îl văd și administratorii. Ceilalți antrenori ai cursului sau ai taberei văd răspunsul fără nume. Îl păstrăm 24 de luni, sau mai puțin dacă îți ștergi contul.'
export const FEEDBACK_CHILD_DATA_NOTE = 'Nu scrie numele copilului sau date despre sănătate.'

export function feedbackPromptTitle(round: Pick<FeedbackRound, 'offerKind' | 'offerTitle'>) {
  const title = round.offerTitle.trim()
  if (round.offerKind === 'CAMP')
    return title ? `Cum a fost tabăra ${title}?` : 'Cum a fost tabăra?'
  return title ? `Cum merge cursul ${title}?` : 'Cum merge cursul?'
}

export function feedbackLastDay(closesAt: string): string {
  const last = new Date(new Date(closesAt).getTime() - 1)
  return formatShortDate(last.toISOString()).slice(0, 5)
}

export function feedbackPromptDetails(round: Pick<FeedbackRound, 'childNames' | 'closesAt'>) {
  const until = `până pe ${feedbackLastDay(round.closesAt)}`
  return round.childNames.length
    ? `Pentru ${round.childNames.join(', ')} · ${until}`
    : `Răspunde ${until}`
}

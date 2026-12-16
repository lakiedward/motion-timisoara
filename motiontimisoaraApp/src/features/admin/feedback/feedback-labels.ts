import type {
  AdminFeedbackAnswer,
  AdminFeedbackFilters,
  FeedbackRecommendation,
} from '@/api/feedback/admin-feedback'

export const KIND_OPTIONS = [
  { value: 'all', label: 'Tabere și cursuri' },
  { value: 'CAMP', label: 'Tabere' },
  { value: 'COURSE', label: 'Cursuri' },
]

export const VIEW_OPTIONS = [
  { value: 'all', label: 'Toate notele' },
  { value: 'low', label: 'Note 1–2' },
  { value: 'hidden', label: 'Doar ascunse' },
]

export function feedbackFilters(kind: string, view: string, query: string): AdminFeedbackFilters {
  return {
    query: query.trim() || undefined,
    offerKind: kind === 'CAMP' || kind === 'COURSE' ? kind : null,
    hiddenOnly: view === 'hidden',
    maxScore: view === 'low' ? 2 : null,
  }
}

const RECOMMENDATION: Record<FeedbackRecommendation, string> = {
  YES: 'Da',
  NO: 'Nu',
  UNSURE: 'Nu știe',
}

type FeedbackText = Pick<AdminFeedbackAnswer, 'likedText' | 'changeText' | 'valueText'>

export function feedbackQuestions(
  answer: FeedbackText & Pick<AdminFeedbackAnswer, 'offerKind' | 'wouldRecommend'>,
) {
  const rows =
    answer.offerKind === 'CAMP'
      ? [
          { label: 'Ce a fost cel mai bine', text: answer.likedText },
          { label: 'Ce ar schimba', text: answer.changeText },
          {
            label: 'Ar recomanda tabăra',
            text: answer.wouldRecommend ? RECOMMENDATION[answer.wouldRecommend] : null,
          },
        ]
      : [
          { label: 'Ce ar schimba în bine', text: answer.changeText },
          { label: 'Cum am adăuga mai multă valoare', text: answer.valueText },
        ]
  return rows.filter((row): row is { label: string; text: string } => !!row.text)
}

export function feedbackPreview(answer: FeedbackText) {
  return [answer.likedText, answer.changeText, answer.valueText].filter(Boolean).join(' · ')
}

export function offerLink(answer: Pick<AdminFeedbackAnswer, 'offerKind' | 'offerId'>) {
  return answer.offerKind === 'CAMP'
    ? `/admin/camps/${answer.offerId}/edit`
    : `/admin/courses/${answer.offerId}/edit`
}

const TIME = new Intl.DateTimeFormat('ro-RO', {
  timeZone: 'Europe/Bucharest',
  day: 'numeric',
  month: 'short',
  year: 'numeric',
})

export function feedbackDate(iso: string) {
  return TIME.format(new Date(iso))
}

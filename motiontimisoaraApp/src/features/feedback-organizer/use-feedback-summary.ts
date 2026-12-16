import { useQuery } from '@tanstack/react-query'

import {
  ORGANIZER_FEEDBACK_SUMMARY_KEY,
  getOfferFeedbackSummary,
  totalNewFeedback,
} from '@/api/feedback/organizer'

export function useFeedbackSummary() {
  const query = useQuery({
    queryKey: ORGANIZER_FEEDBACK_SUMMARY_KEY,
    queryFn: getOfferFeedbackSummary,
    staleTime: 60_000,
    retry: false,
  })
  return { ...query, newCount: totalNewFeedback(query.data) }
}

export function newAnswersLabel(count: number) {
  return count === 1 ? '1 nouă' : `${count} noi`
}

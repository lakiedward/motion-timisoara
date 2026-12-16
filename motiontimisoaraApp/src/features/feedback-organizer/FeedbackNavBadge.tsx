import { Badge } from '@/components/ui/badge'
import { newAnswersLabel, useFeedbackSummary } from './use-feedback-summary'

export default function FeedbackNavBadge() {
  const { newCount } = useFeedbackSummary()
  if (newCount === 0) return null
  return (
    <>
      <Badge aria-hidden="true" className="ml-auto px-1.5 tabular-nums">
        {newCount > 99 ? '99+' : newCount}
      </Badge>
      <span className="sr-only">, {newAnswersLabel(newCount)}</span>
    </>
  )
}

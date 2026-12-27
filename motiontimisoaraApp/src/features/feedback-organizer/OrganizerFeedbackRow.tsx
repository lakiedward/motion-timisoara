import { useId, useState } from 'react'
import { ChevronDown, Eye, EyeOff, Star } from 'lucide-react'

import type { OfferFeedbackAnswer } from '@/api/feedback/organizer'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'
import {
  feedbackDate,
  feedbackPreview,
  feedbackQuestions,
} from '@/features/admin/feedback/feedback-labels'

const ACTION = 'h-touch-target min-h-touch-target lg:h-9 lg:min-h-9'

export default function OrganizerFeedbackRow({
  answer,
  canModerate,
  busy,
  onToggleHidden,
}: {
  answer: OfferFeedbackAnswer
  canModerate: boolean
  busy: boolean
  onToggleHidden: (answer: OfferFeedbackAnswer) => void
}) {
  const [open, setOpen] = useState(false)
  const detailsId = useId()
  const preview = feedbackPreview(answer)
  const questions = feedbackQuestions(answer)
  const round = answer.offerKind === 'COURSE' ? ` · runda ${answer.roundNumber}` : ''

  return (
    <li className="min-w-0">
      <button
        type="button"
        className="hover:bg-muted/50 focus-visible:outline-ring flex min-h-touch-target w-full min-w-0 items-start gap-3 px-3 py-2 text-left focus-visible:outline-2 sm:px-4"
        aria-expanded={open}
        aria-controls={detailsId}
        onClick={() => setOpen((value) => !value)}
      >
        <span
          className={cn(
            'mt-0.5 inline-flex shrink-0 items-center gap-0.5 text-sm font-semibold tabular-nums',
            answer.score <= 2 ? 'text-destructive' : 'text-foreground',
          )}
          aria-label={`Nota ${answer.score} din 5`}
        >
          <Star aria-hidden="true" className="size-3.5" />
          {answer.score}
        </span>
        <span className="min-w-0 flex-1">
          <span className="flex min-w-0 items-center gap-2">
            <span className="text-foreground truncate text-sm font-medium">
              {answer.parentName ?? 'Părinte'}
            </span>
            {answer.hiddenAt && <Badge variant="outline">Ascunsă</Badge>}
          </span>
          <span className="text-muted-foreground block truncate text-xs">
            {feedbackDate(answer.createdAt)}
            {round}
          </span>
          {preview && (
            <span className="text-muted-foreground block truncate text-xs">{preview}</span>
          )}
        </span>
        <ChevronDown
          aria-hidden="true"
          className={cn(
            'text-muted-foreground mt-1 size-4 shrink-0 transition-transform',
            open && 'rotate-180',
          )}
        />
      </button>
      {open && (
        <div id={detailsId} className="space-y-3 px-3 pb-3 sm:px-4">
          {questions.length > 0 ? (
            <dl className="space-y-2 text-sm">
              {questions.map((row) => (
                <div key={row.label}>
                  <dt className="text-muted-foreground text-xs">{row.label}</dt>
                  <dd className="text-foreground break-words whitespace-pre-line">{row.text}</dd>
                </div>
              ))}
            </dl>
          ) : (
            <p className="text-muted-foreground text-sm">Doar nota, fără comentarii.</p>
          )}
          {canModerate && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              className={ACTION}
              disabled={busy}
              onClick={() => onToggleHidden(answer)}
            >
              {answer.hiddenAt ? <Eye aria-hidden="true" /> : <EyeOff aria-hidden="true" />}
              {answer.hiddenAt ? 'Afișează din nou' : 'Ascunde'}
            </Button>
          )}
        </div>
      )}
    </li>
  )
}

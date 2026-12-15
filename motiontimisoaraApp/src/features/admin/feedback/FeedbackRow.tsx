import { useId, useState } from 'react'
import { ChevronDown, Eye, EyeOff, Star, Trash2 } from 'lucide-react'
import { Link } from 'react-router-dom'

import type { AdminFeedbackAnswer } from '@/api/feedback/admin-feedback'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'
import { feedbackDate, feedbackPreview, feedbackQuestions, offerLink } from './feedback-labels'

const ACTION = 'h-touch-target min-h-touch-target lg:h-9 lg:min-h-9'

export default function FeedbackRow({
  answer,
  busy,
  onToggleHidden,
  onDelete,
}: {
  answer: AdminFeedbackAnswer
  busy: boolean
  onToggleHidden: (answer: AdminFeedbackAnswer) => void
  onDelete: (answer: AdminFeedbackAnswer) => void
}) {
  const [open, setOpen] = useState(false)
  const detailsId = useId()
  const title = answer.offerTitle ?? 'Ofertă ștearsă'
  const preview = feedbackPreview(answer)
  const kind = answer.offerKind === 'CAMP' ? 'Tabără' : `Curs · runda ${answer.roundNumber}`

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
            <span className="text-foreground truncate text-sm font-medium">{title}</span>
            {answer.hiddenAt && <Badge variant="outline">Ascunsă</Badge>}
          </span>
          <span className="text-muted-foreground block truncate text-xs">
            {answer.parentName} · {kind} · {feedbackDate(answer.createdAt)}
          </span>
          {preview && (
            <span className="text-muted-foreground block truncate text-xs">{preview}</span>
          )}
        </span>
        <ChevronDown
          aria-hidden="true"
          className={cn('text-muted-foreground mt-1 size-4 shrink-0 transition-transform', open && 'rotate-180')}
        />
      </button>
      {open && (
        <div id={detailsId} className="space-y-3 px-3 pb-3 sm:px-4">
          <dl className="space-y-2 text-sm">
            {feedbackQuestions(answer).map((row) => (
              <div key={row.label}>
                <dt className="text-muted-foreground text-xs">{row.label}</dt>
                <dd className="text-foreground break-words whitespace-pre-line">{row.text}</dd>
              </div>
            ))}
          </dl>
          <p className="text-muted-foreground text-xs break-words">
            <Link to={offerLink(answer)} className="underline-offset-4 hover:underline">
              {title}
            </Link>
            {answer.clubId && answer.clubName && (
              <>
                {' · '}
                <Link to={`/admin/clubs/${answer.clubId}/edit`} className="underline-offset-4 hover:underline">
                  {answer.clubName}
                </Link>
              </>
            )}
            {' · '}
            <Link to={`/admin/users/${answer.parentId}/edit`} className="underline-offset-4 hover:underline">
              {answer.parentName}
            </Link>
            {answer.hiddenAt &&
              ` · Ascunsă ${feedbackDate(answer.hiddenAt)} de ${answer.hiddenByName ?? 'un cont șters'}`}
          </p>
          <div className="flex flex-wrap gap-2">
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
            <Button
              type="button"
              variant="outline"
              size="sm"
              className={cn(ACTION, 'text-destructive')}
              disabled={busy}
              onClick={() => onDelete(answer)}
            >
              <Trash2 aria-hidden="true" /> Șterge
            </Button>
          </div>
        </div>
      )}
    </li>
  )
}

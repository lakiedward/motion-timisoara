import { Link } from 'react-router-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { MessageSquareHeart } from 'lucide-react'
import { toast } from 'sonner'

import {
  dismissFeedbackRound,
  feedbackErrorCode,
  feedbackErrorMessage,
  getMyOpenFeedbackRounds,
  type FeedbackRound,
} from '@/api/feedback/parent'
import { Button } from '@/components/ui/button'
import { FEEDBACK_ROUNDS_KEY, feedbackPromptDetails, feedbackPromptTitle } from './feedback-copy'

export function FeedbackPromptCards() {
  const client = useQueryClient()
  const rounds = useQuery({ queryKey: FEEDBACK_ROUNDS_KEY, queryFn: getMyOpenFeedbackRounds })
  const dismiss = useMutation({
    mutationFn: dismissFeedbackRound,
    onSuccess: (_, roundId) => {
      client.setQueryData<FeedbackRound[]>(FEEDBACK_ROUNDS_KEY, (current) =>
        current?.filter((round) => round.roundId !== roundId),
      )
      void client.invalidateQueries({ queryKey: FEEDBACK_ROUNDS_KEY })
    },
    onError: (error) => toast.error(feedbackErrorMessage(error)),
  })

  if (rounds.isError) {
    if (feedbackErrorCode(rounds.error) === 'feedback_parent_only') return null
    return (
      <div className="bg-card flex flex-wrap items-center gap-3 rounded-xl border p-4">
        <p role="alert" className="min-w-0 flex-1 text-sm">
          Nu am putut încărca cererile de păreri.
        </p>
        <Button
          variant="outline"
          disabled={rounds.isFetching}
          onClick={() => void rounds.refetch()}
          aria-label="Reîncearcă: cererile de păreri"
        >
          {rounds.isFetching ? 'Se reîncearcă…' : 'Reîncearcă'}
        </Button>
      </div>
    )
  }
  if (!rounds.data?.length) return null

  return (
    <section aria-label="Păreri cerute" className="grid gap-3 lg:grid-cols-2">
      {rounds.data.map((round) => {
        const titleId = `feedback-prompt-${round.roundId}`
        const busy = dismiss.isPending && dismiss.variables === round.roundId
        return (
          <article
            key={round.roundId}
            aria-labelledby={titleId}
            className="bg-card flex flex-col gap-3 rounded-xl border p-4"
          >
            <div className="flex items-start gap-3">
              <span
                aria-hidden="true"
                className="bg-primary/10 text-primary grid size-10 shrink-0 place-items-center rounded-xl"
              >
                <MessageSquareHeart className="size-5" />
              </span>
              <div className="min-w-0">
                <h2 id={titleId} className="font-display line-clamp-2 text-base font-bold">
                  {feedbackPromptTitle(round)}
                </h2>
                <p className="text-muted-foreground mt-0.5 line-clamp-2 text-sm">
                  {feedbackPromptDetails(round)}
                </p>
              </div>
            </div>
            <div className="flex flex-wrap gap-2">
              <Button asChild className="flex-1 sm:flex-none">
                <Link to={`/account/pareri/${round.roundId}`}>Spune-ne părerea</Link>
              </Button>
              <Button
                variant="ghost"
                disabled={busy}
                onClick={() => dismiss.mutate(round.roundId)}
                aria-label={`Nu acum: ${feedbackPromptTitle(round)}`}
              >
                {busy ? 'Se ascunde…' : 'Nu acum'}
              </Button>
            </div>
          </article>
        )
      })}
    </section>
  )
}

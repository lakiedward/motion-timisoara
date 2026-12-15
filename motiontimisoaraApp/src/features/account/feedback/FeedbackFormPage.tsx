import { useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { ChevronLeft } from 'lucide-react'

import {
  feedbackErrorCode,
  getMyFeedbackAnswers,
  getMyOpenFeedbackRounds,
  submitFeedbackAnswer,
  FeedbackError,
  type FeedbackErrorCode,
  type FeedbackRound,
} from '@/api/feedback/parent'
import { Button } from '@/components/ui/button'
import { StatusView } from '@/components/ui/status-view'
import { FeedbackForm } from './FeedbackForm'
import {
  FEEDBACK_ANSWERS_KEY,
  FEEDBACK_ROUNDS_KEY,
  feedbackPromptDetails,
  feedbackPromptTitle,
} from './feedback-copy'

const UNAVAILABLE: FeedbackErrorCode[] = [
  'feedback_closed',
  'feedback_not_open',
  'feedback_not_enrolled',
  'feedback_round_not_found',
  'feedback_parent_only',
]

function DashboardLink() {
  return (
    <Button asChild className="mt-3">
      <Link to="/account">Înapoi la panou</Link>
    </Button>
  )
}

function ThankYou({ again = false }: { again?: boolean }) {
  return (
    <StatusView
      state="success"
      titleAs="h1"
      title={again ? 'Ai trimis deja părerea. Mulțumim!' : 'Mulțumim pentru părere!'}
      text="Organizatorul o citește ca să facă lucrurile mai bine."
      action={<DashboardLink />}
    />
  )
}

function Unavailable({ text }: { text: string }) {
  return (
    <StatusView
      state="empty"
      titleAs="h1"
      title="Formularul nu mai este disponibil"
      text={text}
      action={<DashboardLink />}
    />
  )
}

export default function FeedbackFormPage() {
  const { roundId = '' } = useParams()
  const client = useQueryClient()
  const [outcome, setOutcome] = useState<'sent' | FeedbackErrorCode | null>(null)
  const rounds = useQuery({ queryKey: FEEDBACK_ROUNDS_KEY, queryFn: getMyOpenFeedbackRounds })
  const round = rounds.data?.find((item) => item.roundId === roundId)
  const missing = rounds.isSuccess && !round && outcome === null
  const answers = useQuery({
    queryKey: FEEDBACK_ANSWERS_KEY,
    queryFn: getMyFeedbackAnswers,
    enabled: missing,
  })

  const submit = useMutation({
    mutationFn: submitFeedbackAnswer,
    onSuccess: () => finish('sent'),
    onError: (error) => {
      const code = error instanceof FeedbackError ? error.code : feedbackErrorCode(error)
      if (code === 'feedback_already_sent' || UNAVAILABLE.includes(code)) finish(code)
    },
  })

  function finish(result: 'sent' | FeedbackErrorCode) {
    setOutcome(result)
    client.setQueryData<FeedbackRound[]>(FEEDBACK_ROUNDS_KEY, (current) =>
      current?.filter((item) => item.roundId !== roundId),
    )
    void client.invalidateQueries({ queryKey: FEEDBACK_ROUNDS_KEY })
    void client.invalidateQueries({ queryKey: FEEDBACK_ANSWERS_KEY })
  }

  let content
  if (outcome === 'sent') content = <ThankYou />
  else if (outcome === 'feedback_already_sent') content = <ThankYou again />
  else if (outcome) content = <Unavailable text={new FeedbackError(outcome).message} />
  else if (rounds.isPending)
    content = <StatusView state="loading" title="Se încarcă formularul" rows={3} />
  else if (rounds.isError)
    content =
      feedbackErrorCode(rounds.error) === 'feedback_parent_only' ? (
        <Unavailable text={new FeedbackError('feedback_parent_only').message} />
      ) : (
        <StatusView
          state="error"
          onRetry={() => void rounds.refetch()}
          retrying={rounds.isFetching}
        />
      )
  else if (round)
    content = (
      <>
        <div className="mb-3">
          <h1 className="font-display line-clamp-2 text-lg font-extrabold leading-tight">
            {feedbackPromptTitle(round)}
          </h1>
          <p className="text-muted-foreground mt-0.5 truncate text-sm">
            {feedbackPromptDetails(round)}
          </p>
        </div>
        <FeedbackForm
          key={round.roundId}
          round={round}
          pending={submit.isPending}
          error={submit.isError ? submit.error.message : null}
          onSubmit={(answer) => submit.mutate(answer)}
        />
      </>
    )
  else if (answers.isPending)
    content = <StatusView state="loading" title="Se încarcă formularul" rows={1} />
  else if (answers.isError)
    content = (
      <StatusView
        state="error"
        onRetry={() => void answers.refetch()}
        retrying={answers.isFetching}
      />
    )
  else if (answers.data?.some((answer) => answer.roundId === roundId)) content = <ThankYou again />
  else
    content = (
      <Unavailable text="Această părere nu mai poate fi trimisă din contul tău." />
    )

  return (
    <div className="mx-auto max-w-xl">
      <Link
        to="/account"
        className="text-muted-foreground hover:text-foreground min-h-touch-target -ml-1 mb-1 inline-flex items-center gap-1 text-sm"
      >
        <ChevronLeft aria-hidden="true" className="size-4" />
        Panou
      </Link>
      {content}
    </div>
  )
}

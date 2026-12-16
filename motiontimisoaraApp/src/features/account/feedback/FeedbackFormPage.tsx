import { useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { ChevronLeft } from 'lucide-react'

import {
  feedbackErrorCode,
  getMyFeedbackRoundState,
  getMyOpenFeedbackRounds,
  submitFeedbackAnswer,
  FeedbackError,
  type FeedbackErrorCode,
  type FeedbackRound,
  type FeedbackRoundState,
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

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

const STATE_TEXT: Record<Exclude<FeedbackRoundState, 'answered'>, string> = {
  not_open: new FeedbackError('feedback_not_open').message,
  closed: new FeedbackError('feedback_closed').message,
  not_enrolled: new FeedbackError('feedback_not_enrolled').message,
  dismissed: 'Ai ascuns această cerere de părere din panou.',
  open: 'Această părere nu mai poate fi trimisă din contul tău.',
}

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

function NotFound() {
  return (
    <StatusView
      state="empty"
      titleAs="h1"
      title="Formularul nu există sau nu ai acces"
      text="Linkul nu este pentru contul tău sau formularul a fost șters."
      action={<DashboardLink />}
    />
  )
}

function Unavailable({ text, early = false }: { text: string; early?: boolean }) {
  return (
    <StatusView
      state="empty"
      titleAs="h1"
      title={early ? 'Formularul nu este încă deschis' : 'Formularul nu mai este disponibil'}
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
  const validId = UUID.test(roundId)
  const missing = rounds.isSuccess && !round && outcome === null && validId
  const state = useQuery({
    queryKey: ['feedback-round-state', roundId],
    queryFn: () => getMyFeedbackRoundState(roundId),
    enabled: missing,
    retry: (count, error) => !(error instanceof FeedbackError) && count < 1,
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
  else if (outcome === 'feedback_round_not_found') content = <NotFound />
  else if (outcome)
    content = (
      <Unavailable
        text={new FeedbackError(outcome).message}
        early={outcome === 'feedback_not_open'}
      />
    )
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
  else if (!validId) content = <NotFound />
  else if (state.isPending)
    content = <StatusView state="loading" title="Se încarcă formularul" rows={1} />
  else if (state.isError)
    content =
      state.error instanceof FeedbackError ? (
        state.error.code === 'feedback_round_not_found' ? (
          <NotFound />
        ) : (
          <Unavailable text={state.error.message} />
        )
      ) : (
        <StatusView
          state="error"
          onRetry={() => void state.refetch()}
          retrying={state.isFetching}
        />
      )
  else if (state.data === 'answered') content = <ThankYou again />
  else content = <Unavailable text={STATE_TEXT[state.data]} early={state.data === 'not_open'} />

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

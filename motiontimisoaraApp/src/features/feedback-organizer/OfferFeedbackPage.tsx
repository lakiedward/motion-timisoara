import { useEffect, useRef, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Star } from 'lucide-react'
import { useParams } from 'react-router-dom'
import { toast } from 'sonner'

import {
  ORGANIZER_FEEDBACK_QUERY_KEY,
  ORGANIZER_FEEDBACK_SUMMARY_KEY,
  getOfferFeedback,
  markOfferFeedbackSeen,
  offerKindOf,
  setOfferFeedbackHidden,
  type OfferFeedback,
  type OfferFeedbackAnswer,
} from '@/api/feedback/organizer'
import type { FeedbackOfferKind } from '@/api/feedback/admin-feedback'
import { BackLink, PageHeader } from '@/components/page-header/PageHeader'
import { Button } from '@/components/ui/button'
import { StatusView } from '@/components/ui/status-view'
import { plural } from '@/lib/plural'
import { averageLabel } from './feedback-stats'
import OrganizerFeedbackRow from './OrganizerFeedbackRow'
import { useFeedbackSummary } from './use-feedback-summary'

const TOUCH = 'h-touch-target min-h-touch-target lg:h-9 lg:min-h-9'
const FIRST_PAGE = 10

function Stats({ data, kind }: { data: OfferFeedback; kind: FeedbackOfferKind }) {
  if (data.averageScore === null) return null
  const rounds = kind === 'COURSE' && data.rounds.length > 1 ? data.rounds : []
  return (
    <div className="bg-card mb-4 rounded-xl border px-4 py-3">
      <p className="text-foreground flex items-center gap-1.5 text-sm">
        <Star aria-hidden="true" className="text-primary size-4" />
        <span>
          Media <strong className="tabular-nums">{averageLabel(data.averageScore)}</strong> din 5
          {' · '}
          {plural(data.answerCount, 'părere', 'păreri')}
        </span>
      </p>
      {rounds.length > 0 && (
        <ul className="text-muted-foreground mt-1 space-y-0.5 text-xs" aria-label="Media pe runde">
          {rounds.map((round) => (
            <li key={round.roundNumber} className="tabular-nums">
              Runda {round.roundNumber}:{' '}
              {round.averageScore === null
                ? 'doar păreri ascunse'
                : `${averageLabel(round.averageScore)} · ${plural(round.answerCount, 'părere', 'păreri')}`}
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

function useMarkSeen(kind: FeedbackOfferKind | null, id: string, ready: boolean) {
  const qc = useQueryClient()
  const marked = useRef<string | null>(null)
  useEffect(() => {
    const key = `${kind}:${id}`
    if (!kind || !ready || marked.current === key) return
    marked.current = key
    markOfferFeedbackSeen(kind, id)
      .then(() => qc.invalidateQueries({ queryKey: ORGANIZER_FEEDBACK_SUMMARY_KEY }))
      .catch(() => undefined)
  }, [kind, id, ready, qc])
}

export default function OfferFeedbackPage({ baza }: { baza: string }) {
  const qc = useQueryClient()
  const params = useParams()
  const kind = offerKindOf(params.kind)
  const id = params.id ?? ''
  const [showHidden, setShowHidden] = useState(false)
  const [showAll, setShowAll] = useState(false)
  const summary = useFeedbackSummary()
  const offer = summary.data?.find((item) => item.offerKind === kind && item.offerId === id)
  const query = useQuery({
    queryKey: [...ORGANIZER_FEEDBACK_QUERY_KEY, 'offer', kind, id],
    queryFn: () => getOfferFeedback(kind as FeedbackOfferKind, id),
    enabled: !!kind && !!id,
    retry: false,
  })
  useMarkSeen(kind, id, query.isSuccess)

  const hide = useMutation({
    mutationFn: (answer: OfferFeedbackAnswer) =>
      setOfferFeedbackHidden(answer.id, !answer.hiddenAt),
    onSuccess: (_, answer) => {
      toast.success(answer.hiddenAt ? 'Părerea se vede din nou.' : 'Părerea a fost ascunsă.')
      void qc.invalidateQueries({ queryKey: ORGANIZER_FEEDBACK_QUERY_KEY })
    },
    onError: (error) => toast.error(error.message),
  })

  const title =
    offer?.offerTitle ?? (kind === 'CAMP' ? 'Păreri despre tabără' : 'Păreri despre curs')
  const back = <BackLink to={baza}>Înapoi la păreri</BackLink>
  if (!kind || !id)
    return (
      <div className="min-w-0">
        {back}
        <StatusView state="error" title="Pagina nu există." />
      </div>
    )

  const data = query.data
  const hiddenCount = data?.answers.filter((answer) => answer.hiddenAt).length ?? 0
  const answers = (data?.answers ?? []).filter((answer) => showHidden || !answer.hiddenAt)
  const namesHidden =
    data?.canModerate === false && answers.length > 0 && answers.every((item) => !item.parentName)
  const shown = showAll ? answers : answers.slice(0, FIRST_PAGE)

  return (
    <div className="min-w-0">
      {back}
      <PageHeader title={title} className="mt-1 mb-3" />
      {query.isPending ? (
        <StatusView state="loading" title="Se încarcă părerile" />
      ) : query.isError ? (
        <StatusView
          state="error"
          title={query.error.message}
          onRetry={() => void query.refetch()}
        />
      ) : (
        <>
          <Stats data={query.data} kind={kind} />
          {query.data.canModerate && hiddenCount > 0 && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              className={`${TOUCH} mb-3 w-full sm:w-auto`}
              aria-pressed={showHidden}
              onClick={() => setShowHidden((value) => !value)}
            >
              {showHidden ? 'Ascunde părerile ascunse' : `Arată părerile ascunse (${hiddenCount})`}
            </Button>
          )}
          {answers.length === 0 ? (
            <StatusView
              state="empty"
              title={
                hiddenCount > 0 ? 'Toate părerile sunt ascunse.' : 'Nicio părere primită încă.'
              }
            />
          ) : (
            <ul className="bg-card divide-y rounded-xl border" aria-label="Păreri primite">
              {shown.map((answer) => (
                <OrganizerFeedbackRow
                  key={answer.id}
                  answer={answer}
                  canModerate={query.data.canModerate}
                  busy={hide.isPending}
                  onToggleHidden={(item) => hide.mutate(item)}
                />
              ))}
            </ul>
          )}
          {shown.length < answers.length && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              className={`${TOUCH} mt-3 w-full sm:w-auto`}
              onClick={() => setShowAll(true)}
            >
              Vezi toate ({answers.length})
            </Button>
          )}
          <p className="text-muted-foreground mt-3 text-xs">
            Părerile sunt private. Nu le cita public fără acordul părintelui.
            {query.data.canModerate ? ' O părere ascunsă nu mai intră în medie.' : ''}
            {namesHidden ? ' Numele părinților nu sunt afișate.' : ''}
          </p>
        </>
      )}
    </div>
  )
}

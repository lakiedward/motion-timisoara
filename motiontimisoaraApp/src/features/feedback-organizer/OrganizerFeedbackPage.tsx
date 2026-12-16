import { ChevronRight, Star } from 'lucide-react'
import { Link } from 'react-router-dom'

import { offerSlugOf, type OfferFeedbackSummary } from '@/api/feedback/organizer'
import { PageHeader } from '@/components/page-header/PageHeader'
import { Badge } from '@/components/ui/badge'
import { StatusView } from '@/components/ui/status-view'
import { plural } from '@/lib/plural'
import { feedbackDate } from '@/features/admin/feedback/feedback-labels'
import { averageLabel } from './feedback-stats'
import { newAnswersLabel, useFeedbackSummary } from './use-feedback-summary'

function OfferRow({ offer, baza }: { offer: OfferFeedbackSummary; baza: string }) {
  const title = offer.offerTitle ?? 'Ofertă ștearsă'
  const kind = offer.offerKind === 'CAMP' ? 'Tabără' : 'Curs'
  const answers = plural(offer.answerCount, 'părere', 'păreri')
  return (
    <li className="min-w-0">
      <Link
        to={`${baza}/${offerSlugOf(offer.offerKind)}/${offer.offerId}`}
        className="hover:bg-muted/50 focus-visible:outline-ring flex min-h-touch-target min-w-0 items-center gap-3 px-3 py-2 focus-visible:outline-2 focus-visible:-outline-offset-2 sm:px-4"
      >
        <span className="min-w-0 flex-1">
          <span className="flex min-w-0 items-center gap-2">
            <span className="text-foreground truncate text-sm font-medium">{title}</span>
            {offer.newCount > 0 && <Badge>{newAnswersLabel(offer.newCount)}</Badge>}
          </span>
          <span className="text-muted-foreground flex min-w-0 items-center gap-1 text-xs">
            <span className="truncate">
              {kind} · {answers}
              {offer.lastAnswerAt ? ` · ultima ${feedbackDate(offer.lastAnswerAt)}` : ''}
            </span>
          </span>
        </span>
        {offer.averageScore !== null && (
          <span
            className="text-foreground inline-flex shrink-0 items-center gap-0.5 text-sm font-semibold tabular-nums"
            aria-label={`Media ${averageLabel(offer.averageScore)} din 5`}
          >
            <Star aria-hidden="true" className="size-3.5" />
            {averageLabel(offer.averageScore)}
          </span>
        )}
        <ChevronRight aria-hidden="true" className="text-muted-foreground size-4 shrink-0" />
      </Link>
    </li>
  )
}

export default function OrganizerFeedbackPage({ baza }: { baza: string }) {
  const summary = useFeedbackSummary()
  const offers = summary.data ?? []

  return (
    <div className="min-w-0">
      <PageHeader title="Păreri" count={offers.length} />
      <p className="text-muted-foreground mb-4 text-sm">
        Părerile părinților despre taberele și cursurile tale. Le vezi doar tu, antrenorii ofertei
        și administratorii; nu apar public.
      </p>
      {summary.isPending ? (
        <StatusView state="loading" title="Se încarcă părerile" />
      ) : summary.isError ? (
        <StatusView
          state="error"
          title={summary.error.message}
          onRetry={() => void summary.refetch()}
        />
      ) : offers.length === 0 ? (
        <StatusView
          state="empty"
          title="Nicio părere primită încă."
          text="Părinții primesc formularul a doua zi după tabără și, la cursuri, după 6 ședințe."
        />
      ) : (
        <ul className="bg-card divide-y rounded-xl border" aria-label="Oferte cu păreri">
          {offers.map((offer) => (
            <OfferRow key={`${offer.offerKind}-${offer.offerId}`} offer={offer} baza={baza} />
          ))}
        </ul>
      )}
    </div>
  )
}

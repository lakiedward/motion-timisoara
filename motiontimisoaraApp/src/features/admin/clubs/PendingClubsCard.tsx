import { useLayoutEffect, useRef, useState } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { Ban, Check, CircleX, Clock, RotateCcw } from 'lucide-react'
import { toast } from 'sonner'

import { approveClub } from '@/api/admin'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { ConfirmDialog } from '@/components/ui/confirm-dialog'
import { plural } from '@/lib/plural'
import { cn } from '@/lib/utils'
import { ClubCompanyDetails } from './ClubCompanyDetails'
import { ClubDecisionDialog } from './ClubDecisionDialog'
import { ClubRow, EditClubAction } from './ClubGroupCard'
import { previousRejection, rejectionLabel, rejectionMeta } from './club-decision'
import type { ClubSummary } from './club-overview'

const ACTION = 'h-touch-target min-h-touch-target lg:h-9 lg:min-h-9'

function ClampedReason({ text }: { text: string }) {
  const ref = useRef<HTMLSpanElement>(null)
  const [expanded, setExpanded] = useState(false)
  const [overflows, setOverflows] = useState(false)

  useLayoutEffect(() => {
    const el = ref.current
    if (!el || expanded) return
    const check = () => setOverflows(el.scrollHeight > el.clientHeight + 1)
    check()
    if (typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(check)
    observer.observe(el)
    return () => observer.disconnect()
  }, [text, expanded])

  return (
    <span className="flex flex-col items-start">
      <span ref={ref} className={cn('text-foreground break-words', !expanded && 'line-clamp-2')}>
        {text}
      </span>
      {(overflows || expanded) && (
        <button
          type="button"
          aria-expanded={expanded}
          onClick={() => setExpanded((value) => !value)}
          className="text-primary min-h-touch-target text-sm font-semibold lg:min-h-8"
        >
          {expanded ? 'Mai puțin' : 'Mai mult'}
        </button>
      )}
    </span>
  )
}

function RejectionNote({ club }: { club: ClubSummary }) {
  return (
    <span className="mt-1.5 flex flex-col items-start gap-1 text-sm">
      <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
        <Badge variant="outline">
          <CircleX aria-hidden="true" /> {rejectionLabel(club)}
        </Badge>
        <span className="text-muted-foreground text-xs">{rejectionMeta(club)}</span>
      </span>
      {club.rejection_reason && <ClampedReason text={club.rejection_reason} />}
    </span>
  )
}

function PreviousRejectionNote({ club }: { club: ClubSummary }) {
  const previous = previousRejection(club)
  if (!previous) return null
  return (
    <span className="mt-1.5 flex flex-col items-start gap-1 text-sm">
      <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
        <Badge variant="highlight">
          <RotateCcw aria-hidden="true" /> {previous.badge}
        </Badge>
        <span className="text-muted-foreground text-xs">{previous.resubmittedOn}</span>
      </span>
      <span className="text-muted-foreground text-xs">{previous.decision}</span>
      {previous.reason && <ClampedReason text={previous.reason} />}
    </span>
  )
}

function PendingDetails({ club }: { club: ClubSummary }) {
  return (
    <>
      <PreviousRejectionNote club={club} />
      <ClubCompanyDetails club={club} />
    </>
  )
}

export function PendingClubsCard({
  clubs,
  query,
  coursesKnown,
  rejected = false,
}: {
  clubs: ClubSummary[]
  query: string
  coursesKnown: boolean
  rejected?: boolean
}) {
  const qc = useQueryClient()
  const [target, setTarget] = useState<ClubSummary | null>(null)
  const [approveOpen, setApproveOpen] = useState(false)
  const [rejectOpen, setRejectOpen] = useState(false)
  const approve = useMutation({
    mutationFn: (club: ClubSummary) => approveClub(club.id),
    onSuccess: (_res, club) => {
      setApproveOpen(false)
      void qc.invalidateQueries({ queryKey: ['admin-clubs'] })
      toast.success(`Clubul ${club.name} a fost aprobat.`)
    },
    onError: () => toast.error('Nu am putut aproba clubul.'),
  })

  if (clubs.length === 0) return null

  const titleId = rejected ? 'rejected-clubs-title' : 'pending-clubs-title'
  const open = (club: ClubSummary, dialog: 'approve' | 'reject') => {
    setTarget(club)
    if (dialog === 'approve') setApproveOpen(true)
    else setRejectOpen(true)
  }

  return (
    <section
      aria-labelledby={titleId}
      className={
        rejected
          ? 'bg-card overflow-hidden rounded-xl border'
          : 'bg-card border-primary/40 overflow-hidden rounded-xl border'
      }
    >
      <div className="flex min-h-16 items-center gap-3 px-4 py-3 md:px-5">
        <span
          className={
            rejected
              ? 'bg-secondary text-muted-foreground grid size-10 shrink-0 place-items-center rounded-full'
              : 'bg-primary/10 text-primary grid size-10 shrink-0 place-items-center rounded-full'
          }
        >
          {rejected ? (
            <Ban aria-hidden="true" className="size-5" />
          ) : (
            <Clock aria-hidden="true" className="size-5" />
          )}
        </span>
        <span className="min-w-0 flex-1">
          <h2 id={titleId} className="font-display text-foreground font-semibold">
            {rejected ? 'Respinse sau cu aprobarea retrasă' : 'De aprobat'}
          </h2>
          <span className="text-muted-foreground block text-sm">
            <strong className="text-foreground tabular-nums">{clubs.length}</strong>{' '}
            {rejected
              ? `${plural(clubs.length, 'club', 'cluburi', true)}, ascunse de pe site`
              : clubs.length === 1
                ? 'club nou, ascuns de pe site până îl aprobi'
                : `${plural(clubs.length, 'club nou', 'cluburi noi', true)}, ascunse de pe site până le aprobi`}
          </span>
        </span>
      </div>
      <ul className="divide-y border-t">
        {clubs.map((club) => (
          <ClubRow
            key={club.id}
            club={club}
            query={query}
            coursesKnown={coursesKnown}
            details={rejected ? <RejectionNote club={club} /> : <PendingDetails club={club} />}
            action={
              <>
                <EditClubAction club={club} compact={!rejected} />
                {!rejected && (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className={ACTION}
                    aria-label={`Respinge ${club.name}`}
                    onClick={() => open(club, 'reject')}
                  >
                    <CircleX aria-hidden="true" /> Respinge
                  </Button>
                )}
                <Button
                  type="button"
                  size="sm"
                  className={ACTION}
                  aria-label={`Aprobă ${club.name}`}
                  onClick={() => open(club, 'approve')}
                >
                  <Check aria-hidden="true" /> Aprobă
                </Button>
              </>
            }
          />
        ))}
      </ul>
      <ConfirmDialog
        open={approveOpen}
        onOpenChange={setApproveOpen}
        title={`Aprobi clubul ${target?.name ?? ''}?`}
        description="Clubul apare pe paginile publice și își poate publica cursurile, taberele și activitățile."
        confirmLabel={approve.isPending ? 'Se aprobă…' : 'Aprobă clubul'}
        cancelLabel="Renunță"
        onConfirm={() => target && approve.mutate(target)}
        pending={approve.isPending}
      />
      {!rejected && (
        <ClubDecisionDialog
          club={target}
          decision="reject"
          open={rejectOpen}
          onOpenChange={setRejectOpen}
        />
      )}
    </section>
  )
}

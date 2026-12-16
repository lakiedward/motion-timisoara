import { useRef } from 'react'
import { Link, Outlet } from 'react-router-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { CircleAlert, Clock } from 'lucide-react'
import { toast } from 'sonner'

import { getMyClub, resubmitClub } from '@/api/club'
import { ClampedReason } from '@/components/ClampedReason'
import { Button } from '@/components/ui/button'
import { StatusView } from '@/components/ui/status-view'
import { CLUB_DECISION_COPY, ownClubDecision, type OwnClubDecision } from './club-decision'

export function ClubApprovalGate() {
  const clubQuery = useQuery({ queryKey: ['my-club'], queryFn: getMyClub, retry: false })
  if (clubQuery.isPending) return <StatusView state="loading" title="Se încarcă clubul" />
  if (clubQuery.isError) {
    return (
      <StatusView
        state="error"
        title="Nu am putut încărca clubul."
        text="Verifică conexiunea și încearcă din nou."
        onRetry={() => void clubQuery.refetch()}
        retrying={clubQuery.isRefetching}
      />
    )
  }
  const club = clubQuery.data
  if (club && !club.approved_at) {
    const decision = ownClubDecision(club)
    return decision ? (
      <ClubRejectedScreen clubId={club.id} clubName={club.name} decision={decision} />
    ) : (
      <ClubPendingScreen clubName={club.name} />
    )
  }
  return <Outlet />
}

function isAlreadyResubmitted(error: Error) {
  return (error.cause as { hint?: string } | undefined)?.hint === 'club_not_rejected'
}

function ResubmitButton({ clubId, variant }: { clubId: string; variant?: 'outline' }) {
  const qc = useQueryClient()
  const inFlight = useRef(false)
  const resubmitted = useRef(false)
  const mutation = useMutation({
    mutationFn: () => resubmitClub(clubId),
    onSuccess: () => {
      resubmitted.current = true
      toast.success(CLUB_DECISION_COPY.resubmitted)
    },
    onError: (error) => {
      if (resubmitted.current && isAlreadyResubmitted(error)) return
      toast.error(error.message)
    },
    onSettled: () => {
      inFlight.current = false
      return qc.invalidateQueries({ queryKey: ['my-club'] })
    },
  })
  return (
    <Button
      type="button"
      variant={variant}
      className="h-touch-target min-h-touch-target"
      disabled={mutation.isPending}
      aria-busy={mutation.isPending}
      onClick={() => {
        if (inFlight.current) return
        inFlight.current = true
        mutation.mutate()
      }}
    >
      {mutation.isPending ? CLUB_DECISION_COPY.resubmitting : CLUB_DECISION_COPY.resubmitAction}
    </Button>
  )
}

export function ClubRejectedScreen({
  clubId,
  clubName,
  decision,
}: {
  clubId: string
  clubName: string
  decision: OwnClubDecision
}) {
  const copy = CLUB_DECISION_COPY[decision.kind]
  return (
    <section
      aria-labelledby="club-rejected-title"
      className="bg-card grid justify-items-center gap-2 rounded-xl border px-4 py-8 text-center sm:px-6 sm:py-12"
    >
      <span className="bg-destructive/10 text-destructive mb-2 grid size-12 place-items-center rounded-full">
        <CircleAlert aria-hidden="true" className="size-6" />
      </span>
      <h1 id="club-rejected-title" className="font-display text-foreground text-2xl font-bold">
        {copy.title}
      </h1>
      <p className="text-muted-foreground max-w-100 text-sm">
        {copy.lead(clubName, decision.date)}
      </p>
      <div className="bg-muted/50 w-full max-w-100 rounded-lg border px-3 py-2 text-left">
        <p className="text-muted-foreground text-xs font-semibold">
          {CLUB_DECISION_COPY.reasonLabel}
        </p>
        <p className="text-foreground text-sm break-words">{decision.reason}</p>
      </div>
      <p className="text-muted-foreground max-w-100 text-sm">{CLUB_DECISION_COPY.next}</p>
      <div className="mt-3 flex w-full max-w-100 flex-col gap-2 sm:w-auto sm:flex-row">
        <Button asChild variant="outline" className="h-touch-target min-h-touch-target">
          <Link to="/club/profile">{CLUB_DECISION_COPY.fixAction}</Link>
        </Button>
        <ResubmitButton clubId={clubId} />
      </div>
    </section>
  )
}

export function ClubDecisionNotice() {
  const { data: club } = useQuery({ queryKey: ['my-club'], queryFn: getMyClub, retry: false })
  const decision = club ? ownClubDecision(club) : null
  if (!club || !decision) return null
  const copy = CLUB_DECISION_COPY[decision.kind]
  return (
    <section
      aria-labelledby="club-decision-notice-title"
      className="border-destructive/40 bg-destructive/5 mb-6 space-y-2 rounded-xl border p-4"
    >
      <h2
        id="club-decision-notice-title"
        className="text-foreground flex items-center gap-2 text-base font-semibold"
      >
        <CircleAlert aria-hidden="true" className="text-destructive size-5 shrink-0" />
        {copy.title}
      </h2>
      <div className="text-sm">
        <span className="font-semibold">{CLUB_DECISION_COPY.reasonLabel}:</span>
        <ClampedReason text={decision.reason} />
      </div>
      <p className="text-muted-foreground text-sm">{CLUB_DECISION_COPY.next}</p>
      <ResubmitButton clubId={club.id} variant="outline" />
    </section>
  )
}

export function ClubPendingScreen({ clubName }: { clubName: string }) {
  return (
    <section
      aria-labelledby="club-pending-title"
      className="bg-card grid justify-items-center gap-2 rounded-xl border px-6 py-12 text-center"
    >
      <span className="bg-primary/10 text-primary mb-2 grid size-12 place-items-center rounded-full">
        <Clock aria-hidden="true" className="size-6" />
      </span>
      <h1 id="club-pending-title" className="font-display text-foreground text-2xl font-bold">
        Clubul tău așteaptă aprobarea
      </h1>
      <p className="text-muted-foreground max-w-100 text-sm">
        Un administrator Motion verifică datele clubului {clubName}. După aprobare se deschide
        panoul, iar clubul apare pe site.
      </p>
      <Button asChild variant="outline" className="h-touch-target min-h-touch-target mt-3">
        <Link to="/club/profile">Completează profilul clubului</Link>
      </Button>
    </section>
  )
}

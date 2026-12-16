import { useRef, useState, type ComponentProps } from 'react'
import { Link } from 'react-router-dom'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { HeartPulse } from 'lucide-react'
import { toast } from 'sonner'

import { setChildHealthConsent } from '@/api/account'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { ConfirmDialog } from '@/components/ui/confirm-dialog'
import { HEALTH_COPY, consentDate } from './child-health'

const linkClass =
  'text-primary min-h-touch-target min-w-touch-target inline-flex items-center underline underline-offset-4'

function useHealthConsent(childId: string) {
  const qc = useQueryClient()
  const inFlight = useRef(false)
  const mutation = useMutation({
    mutationFn: (given: boolean) => setChildHealthConsent(childId, given),
    onSettled: () => {
      inFlight.current = false
      void qc.invalidateQueries({ queryKey: ['children'] })
      void qc.invalidateQueries({ queryKey: ['child', childId] })
      return qc.invalidateQueries({ queryKey: ['child-health-pending'] })
    },
  })
  const run = (given: boolean, done: () => void, success: string, failure: string) => {
    if (inFlight.current) return
    inFlight.current = true
    mutation.mutate(given, {
      onSuccess: () => {
        done()
        toast.success(success)
      },
      onError: () => toast.error(failure),
    })
  }
  return { run, pending: mutation.isPending }
}

function ConsentText() {
  return (
    <span>
      <span className="font-medium">{HEALTH_COPY.consentLabel}</span> {HEALTH_COPY.consentNote}
    </span>
  )
}

function DetailsLink() {
  return (
    <Link to={HEALTH_COPY.detailsHref} className={linkClass}>
      {HEALTH_COPY.details}
    </Link>
  )
}

export function HealthConsentField({
  childId,
  givenAt,
  checkbox,
  onWithdrawn,
}: {
  childId: string | null
  givenAt: string | null
  checkbox: Omit<ComponentProps<'input'>, 'type'>
  onWithdrawn?: () => void
}) {
  const [confirming, setConfirming] = useState(false)
  const consent = useHealthConsent(childId ?? '')
  const given = givenAt !== null
  return (
    <div className="bg-muted/40 space-y-1 rounded-lg border p-3">
      <label className="flex items-start gap-3 text-sm">
        <Checkbox {...checkbox} className="mt-0.5" disabled={given || checkbox.disabled} />
        <ConsentText />
      </label>
      <div className="flex flex-wrap items-center gap-x-4 pl-8 text-sm">
        <DetailsLink />
        {given && childId && (
          <>
            <span className="text-muted-foreground">
              {HEALTH_COPY.givenOn(consentDate(givenAt))}
            </span>
            <Button
              type="button"
              variant="outline"
              className="h-touch-target min-h-touch-target"
              onClick={() => setConfirming(true)}
            >
              {HEALTH_COPY.withdraw}
            </Button>
          </>
        )}
      </div>
      <ConfirmDialog
        open={confirming}
        onOpenChange={setConfirming}
        title={HEALTH_COPY.withdrawTitle}
        description={HEALTH_COPY.withdrawText}
        confirmLabel={HEALTH_COPY.withdrawAction}
        destructive
        pending={consent.pending}
        onConfirm={() =>
          consent.run(
            false,
            () => {
              setConfirming(false)
              onWithdrawn?.()
            },
            HEALTH_COPY.withdrawn,
            HEALTH_COPY.withdrawFailed,
          )
        }
      />
    </div>
  )
}

export function HealthConsentPending({ childId, name }: { childId: string; name: string }) {
  const [dialog, setDialog] = useState<'give' | 'delete' | null>(null)
  const [agreed, setAgreed] = useState(false)
  const consent = useHealthConsent(childId)
  const close = () => {
    setDialog(null)
    setAgreed(false)
  }
  return (
    <div
      role="region"
      aria-label={HEALTH_COPY.pendingGiveTitle}
      className="border-highlight/40 bg-highlight/10 space-y-3 rounded-lg border p-3 text-sm"
    >
      <p className="flex items-start gap-2">
        <HeartPulse className="text-highlight-ink mt-0.5 size-4 shrink-0" aria-hidden="true" />
        {HEALTH_COPY.pending(name)}
      </p>
      <div className="grid grid-cols-2 gap-2 sm:flex">
        <Button
          type="button"
          className="h-touch-target min-h-touch-target"
          onClick={() => setDialog('give')}
        >
          {HEALTH_COPY.pendingGive}
        </Button>
        <Button
          type="button"
          variant="outline"
          className="h-touch-target min-h-touch-target"
          onClick={() => setDialog('delete')}
        >
          {HEALTH_COPY.pendingDelete}
        </Button>
      </div>
      <ConfirmDialog
        open={dialog === 'give'}
        onOpenChange={(open) => !open && close()}
        title={HEALTH_COPY.pendingGiveTitle}
        confirmLabel={HEALTH_COPY.pendingGive}
        confirmDisabled={!agreed}
        pending={consent.pending}
        onConfirm={() => consent.run(true, close, HEALTH_COPY.pendingGiven, HEALTH_COPY.failed)}
      >
        <label className="flex items-start gap-3 text-sm">
          <Checkbox
            className="mt-0.5"
            checked={agreed}
            onChange={(event) => setAgreed(event.target.checked)}
          />
          <ConsentText />
        </label>
        <div className="pl-8 text-sm">
          <DetailsLink />
        </div>
      </ConfirmDialog>
      <ConfirmDialog
        open={dialog === 'delete'}
        onOpenChange={(open) => !open && close()}
        title={HEALTH_COPY.pendingDeleteTitle(name)}
        description={HEALTH_COPY.pendingDeleteText}
        confirmLabel={HEALTH_COPY.pendingDelete}
        destructive
        pending={consent.pending}
        onConfirm={() => consent.run(false, close, HEALTH_COPY.pendingDeleted, HEALTH_COPY.failed)}
      />
    </div>
  )
}

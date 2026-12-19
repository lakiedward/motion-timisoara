import { useRef, useState } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'

import { ADMIN_AUDIT_QUERY_KEY } from '@/api/audit/admin-audit'
import {
  CAMP_CANCELLATIONS_QUERY_KEY,
  getCampCancellations,
  type CampCancellation,
} from '@/api/payments/camp-cancellations'
import { retainCampDeposit } from '@/api/payments/camp-retention'
import { Button } from '@/components/ui/button'
import { ConfirmDialog } from '@/components/ui/confirm-dialog'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { formatMoney } from '@/lib/money'
import { returnState } from './camp-returns'
import { CHANGED_MESSAGE, bringIntoView, REASON_HINT } from './payment-history'

const TOUCH = 'h-touch-target min-h-touch-target lg:h-9 lg:min-h-9'

export function RetainForm({
  cancellation,
  onDone,
}: {
  cancellation: CampCancellation
  onDone: () => void
}) {
  const queryClient = useQueryClient()
  const [editing, setEditing] = useState(false)
  const [reason, setReason] = useState('')
  const [touched, setTouched] = useState(false)
  const [confirming, setConfirming] = useState(false)
  const sent = useRef(false)
  const amount = formatMoney(cancellation.undecided, cancellation.currency)
  const valid = reason.trim().length >= 3
  const error = touched && !valid ? 'Scrie motivul (minim 3 caractere).' : null

  const retain = useMutation({
    mutationFn: async () => {
      const latest = await queryClient.fetchQuery({
        queryKey: CAMP_CANCELLATIONS_QUERY_KEY,
        queryFn: getCampCancellations,
        staleTime: 0,
      })
      const current = latest.find((item) => item.enrollmentId === cancellation.enrollmentId)
      if (
        current?.undecided !== cancellation.undecided ||
        current.organizerCancelledAt !== cancellation.organizerCancelledAt
      )
        throw new Error(CHANGED_MESSAGE)
      return retainCampDeposit({
        enrollmentId: cancellation.enrollmentId,
        amount: cancellation.undecided,
        reason: reason.trim(),
      })
    },
    onSuccess: (changed) => {
      if (changed) toast.success('Suma reținută a fost notată.')
      else toast.info('Suma era deja notată ca reținută.')
      onDone()
    },
    onError: (failure: Error) => {
      sent.current = false
      toast.error(failure.message || 'Nu am putut nota suma reținută.')
    },
    onSettled: () => {
      setConfirming(false)
      void queryClient.invalidateQueries({ queryKey: CAMP_CANCELLATIONS_QUERY_KEY })
      void queryClient.invalidateQueries({ queryKey: ADMIN_AUDIT_QUERY_KEY })
    },
  })

  if (returnState(cancellation) !== 'decide') return null
  if (!editing) {
    return (
      <Button type="button" variant="outline" className={TOUCH} onClick={() => setEditing(true)}>
        Reține {amount}
      </Button>
    )
  }

  const submit = () => {
    setTouched(true)
    if (valid) setConfirming(true)
  }

  return (
    <section
      ref={bringIntoView}
      aria-labelledby="retain-title"
      className="bg-card scroll-mb-4 space-y-4 rounded-xl border p-4"
    >
      <div className="space-y-1">
        <h3 id="retain-title" className="font-display font-semibold">
          Suma rămâne la organizator
        </h3>
        <p className="text-muted-foreground text-sm">
          Se reține tot ce a rămas de decis: {amount}.
        </p>
      </div>
      <div className="grid gap-1.5">
        <Label htmlFor="retain-reason">Motivul reținerii</Label>
        <Textarea
          id="retain-reason"
          maxLength={500}
          value={reason}
          onChange={(event) => setReason(event.target.value)}
          aria-invalid={!!error}
          aria-describedby={error ? 'retain-reason-hint retain-reason-error' : 'retain-reason-hint'}
        />
        <p id="retain-reason-hint" className="text-muted-foreground text-xs">
          Participantul vede suma și motivul, iar organizatorul și numele tău. {REASON_HINT}
        </p>
        {error && (
          <p id="retain-reason-error" className="text-destructive text-sm">
            {error}
          </p>
        )}
      </div>
      <Button
        type="button"
        className={`${TOUCH} w-full`}
        disabled={retain.isPending}
        onClick={submit}
      >
        Reține {amount}
      </Button>
      <ConfirmDialog
        open={confirming}
        onOpenChange={setConfirming}
        title={`Reții ${amount}?`}
        description="Participantul vede suma și motivul. Dacă te răzgândești, poți nota ulterior o restituire din plată."
        confirmLabel="Da, reține suma"
        cancelLabel="Renunță"
        pending={retain.isPending}
        onConfirm={() => {
          if (sent.current) return
          sent.current = true
          retain.mutate()
        }}
      />
    </section>
  )
}

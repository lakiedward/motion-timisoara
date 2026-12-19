import { useRef, useState } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'

import { ADMIN_AUDIT_QUERY_KEY } from '@/api/audit/admin-audit'
import { ADMIN_PAYMENTS_QUERY_KEY, type AdminPayment } from '@/api/payments/admin-payments'
import {
  CAMP_CANCELLATIONS_QUERY_KEY,
  cancelCampEnrollment,
  getPaymentEnrollmentId,
  type CancellationResult,
  type WithdrawnBy,
} from '@/api/payments/camp-cancellations'
import { CASH_PAYMENTS_QUERY_KEY } from '@/api/payments/cash-payments'
import { Button } from '@/components/ui/button'
import { ConfirmDialog } from '@/components/ui/confirm-dialog'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { formatMoney } from '@/lib/money'
import { CHANGED_MESSAGE, bringIntoView, REASON_HINT } from './payment-history'

const TOUCH = 'h-touch-target min-h-touch-target lg:h-9 lg:min-h-9'
const WITHDRAWN: Record<WithdrawnBy, string> = {
  PARTICIPANT: 'S-a retras participantul.',
  ORGANIZER: 'A anulat organizatorul.',
}
const OPTIONS: { value: WithdrawnBy; label: string }[] = [
  { value: 'PARTICIPANT', label: 'Participantul' },
  { value: 'ORGANIZER', label: 'Organizatorul' },
]

function consequence(by: WithdrawnBy, held: number, currency: string) {
  if (held <= 0) return 'Nu sunt bani de restituit.'
  const amount = formatMoney(held, currency)
  return by === 'ORGANIZER'
    ? `Toată suma rămasă, ${amount}, trece la „De restituit”.`
    : `Din ${amount}, stabilești tu cât se restituie și cât se reține, după condițiile acceptate la înscriere.`
}

function outcome(result: CancellationResult, currency: string) {
  if (result.owed > 0) return `De restituit: ${formatMoney(result.owed, currency)}.`
  if (result.undecided > 0) return `De decis: ${formatMoney(result.undecided, currency)}.`
  return 'Nu sunt bani de restituit.'
}

export function CancelEnrollmentForm({
  payment,
  onDone,
}: {
  payment: AdminPayment
  onDone: () => void
}) {
  const queryClient = useQueryClient()
  const [by, setBy] = useState<WithdrawnBy | null>(null)
  const [reason, setReason] = useState('')
  const [touched, setTouched] = useState(false)
  const [confirming, setConfirming] = useState(false)
  const sent = useRef(false)
  const held = payment.collected_amount ?? 0
  const reasonError =
    touched && reason.trim().length < 3 ? 'Scrie motivul (minim 3 caractere).' : null
  const byError = touched && !by ? 'Alege cine s-a retras.' : null

  const cancel = useMutation({
    mutationFn: async (withdrawnBy: WithdrawnBy) => {
      await queryClient.refetchQueries(
        { queryKey: ADMIN_PAYMENTS_QUERY_KEY, type: 'active' },
        { throwOnError: true },
      )
      const current = queryClient
        .getQueriesData<AdminPayment[]>({ queryKey: ADMIN_PAYMENTS_QUERY_KEY, type: 'active' })
        .flatMap(([, rows]) => rows ?? [])
        .find((row) => row.source === payment.source && row.id === payment.id)
      if (
        current?.enrollment_status !== payment.enrollment_status ||
        current.collected_amount !== payment.collected_amount
      )
        throw new Error(CHANGED_MESSAGE)
      return cancelCampEnrollment({
        enrollmentId: await getPaymentEnrollmentId(payment.id),
        reason: reason.trim(),
        withdrawnBy,
      })
    },
    onSuccess: (result) => {
      if (result.changed)
        toast.success(`Înscrierea a fost anulată. ${outcome(result, payment.currency)}`)
      else toast.info('Înscrierea era deja anulată. Verifică istoricul.')
      onDone()
    },
    onError: (error: Error) => {
      sent.current = false
      toast.error(error.message || 'Nu am putut anula înscrierea.')
    },
    onSettled: () => {
      setConfirming(false)
      void queryClient.invalidateQueries({ queryKey: ADMIN_PAYMENTS_QUERY_KEY })
      void queryClient.invalidateQueries({ queryKey: CASH_PAYMENTS_QUERY_KEY })
      void queryClient.invalidateQueries({ queryKey: CAMP_CANCELLATIONS_QUERY_KEY })
      void queryClient.invalidateQueries({ queryKey: ADMIN_AUDIT_QUERY_KEY })
    },
  })

  const submit = () => {
    setTouched(true)
    if (by && reason.trim().length >= 3) setConfirming(true)
  }

  return (
    <section
      ref={bringIntoView}
      aria-labelledby="cancel-enrollment-title"
      className="bg-card scroll-mb-4 space-y-4 rounded-xl border p-4"
    >
      <h3 id="cancel-enrollment-title" className="font-display font-semibold">
        Anulează înscrierea
      </h3>
      <div className="grid gap-1.5">
        <p id="withdrawn-by" className="text-sm font-medium">
          Cine s-a retras?
        </p>
        <div role="group" aria-labelledby="withdrawn-by" className="grid grid-cols-2 gap-2">
          {OPTIONS.map((option) => (
            <Button
              key={option.value}
              type="button"
              variant={by === option.value ? 'default' : 'outline'}
              aria-pressed={by === option.value}
              className={TOUCH}
              onClick={() => setBy(option.value)}
            >
              {option.label}
            </Button>
          ))}
        </div>
        {byError && (
          <p role="alert" className="text-destructive text-sm">
            {byError}
          </p>
        )}
        {by && (
          <p className="text-muted-foreground text-sm">{consequence(by, held, payment.currency)}</p>
        )}
      </div>
      <div className="grid gap-1.5">
        <Label htmlFor="cancel-reason">Motivul anulării</Label>
        <Textarea
          id="cancel-reason"
          maxLength={500}
          value={reason}
          onChange={(event) => setReason(event.target.value)}
          aria-invalid={!!reasonError}
          aria-describedby={
            reasonError ? 'cancel-reason-hint cancel-reason-error' : 'cancel-reason-hint'
          }
        />
        <p id="cancel-reason-hint" className="text-muted-foreground text-xs">
          Participantul vede motivul, iar organizatorul și numele tău. {REASON_HINT}
        </p>
        {reasonError && (
          <p id="cancel-reason-error" className="text-destructive text-sm">
            {reasonError}
          </p>
        )}
      </div>
      <Button
        type="button"
        variant="destructive"
        className={`${TOUCH} w-full`}
        disabled={cancel.isPending}
        onClick={submit}
      >
        Anulează înscrierea
      </Button>
      <ConfirmDialog
        open={confirming}
        onOpenChange={setConfirming}
        title={`Anulezi înscrierea lui ${payment.participant_name ?? 'participant'}?`}
        description={`${by ? `${WITHDRAWN[by]} ${consequence(by, held, payment.currency)} ` : ''}Locul se eliberează imediat și nu poți reveni asupra anulării.`}
        confirmLabel="Da, anulează înscrierea"
        cancelLabel="Renunță"
        destructive
        pending={cancel.isPending}
        onConfirm={() => {
          if (!by || sent.current) return
          sent.current = true
          cancel.mutate(by)
        }}
      />
    </section>
  )
}

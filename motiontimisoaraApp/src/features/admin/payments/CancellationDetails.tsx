import { useState } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'

import { ADMIN_AUDIT_QUERY_KEY } from '@/api/audit/admin-audit'
import { ADMIN_PAYMENTS_QUERY_KEY } from '@/api/payments/admin-payments'
import {
  CAMP_CANCELLATIONS_QUERY_KEY,
  confirmCampRefund,
  type CampCancellation,
  type CancellationEvent,
} from '@/api/payments/camp-cancellations'
import { CASH_PAYMENTS_QUERY_KEY } from '@/api/payments/cash-payments'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { ConfirmDialog } from '@/components/ui/confirm-dialog'
import { formatMoney } from '@/lib/money'
import { RETURN_LABEL, eventAuthor, returnState, withdrawnLabel } from './camp-returns'
import { whenLabel } from './payment-history'

const TOUCH = 'h-touch-target min-h-touch-target lg:h-9 lg:min-h-9'

function ConfirmReturn({ cancellation }: { cancellation: CampCancellation }) {
  const queryClient = useQueryClient()
  const [open, setOpen] = useState(false)
  const amount = formatMoney(cancellation.owed, cancellation.currency)
  const confirm = useMutation({
    mutationFn: (refundId: string) => confirmCampRefund(refundId),
    onSuccess: (changed) => {
      if (changed) toast.success('Restituirea a fost confirmată.')
      else toast.info('Restituirea era deja confirmată.')
    },
    onError: (error: Error) => toast.error(error.message || 'Nu am putut confirma restituirea.'),
    onSettled: () => {
      setOpen(false)
      void queryClient.invalidateQueries({ queryKey: ADMIN_PAYMENTS_QUERY_KEY })
      void queryClient.invalidateQueries({ queryKey: CASH_PAYMENTS_QUERY_KEY })
      void queryClient.invalidateQueries({ queryKey: CAMP_CANCELLATIONS_QUERY_KEY })
      void queryClient.invalidateQueries({ queryKey: ADMIN_AUDIT_QUERY_KEY })
    },
  })
  const refundId = cancellation.owedRefundId
  if (!refundId) return null
  return (
    <>
      <Button type="button" className={`${TOUCH} w-full`} onClick={() => setOpen(true)}>
        Confirmă restituirea: {amount}
      </Button>
      <ConfirmDialog
        open={open}
        onOpenChange={setOpen}
        title={`S-au dat înapoi ${amount}?`}
        description="Confirmă numai după ce participantul a primit banii. Confirmarea nu se poate anula."
        confirmLabel="Da, banii au fost dați"
        pending={confirm.isPending}
        onConfirm={() => confirm.mutate(refundId)}
      />
    </>
  )
}

export function CancellationDetails({ cancellation }: { cancellation: CampCancellation }) {
  const state = returnState(cancellation)
  const amounts: [string, number][] = [
    ['Încasat', cancellation.collected],
    ['Restituit', cancellation.returned],
    ['De restituit', cancellation.owed],
    ['De decis', cancellation.undecided],
    ['Reținut', cancellation.retained],
  ]
  return (
    <section
      aria-labelledby="cancellation-title"
      className="bg-card space-y-3 rounded-xl border p-4 text-sm"
    >
      <div className="flex items-start justify-between gap-3">
        <div>
          <h3 id="cancellation-title" className="font-display text-base font-semibold">
            {withdrawnLabel(cancellation)}
          </h3>
          {cancellation.cancelledAt && (
            <p className="text-muted-foreground">{whenLabel(cancellation.cancelledAt)}</p>
          )}
        </div>
        <Badge variant={state === 'settled' ? 'outline' : 'highlight'}>{RETURN_LABEL[state]}</Badge>
      </div>
      {cancellation.cancelledBy === 'PARTICIPANT' && cancellation.organizerCancelledAt && (
        <p className="font-medium">
          Ulterior a anulat și organizatorul: {whenLabel(cancellation.organizerCancelledAt)}.
          {state === 'decide' && ' Ține cont de asta când stabilești suma.'}
        </p>
      )}
      <dl className="grid grid-cols-2 gap-3">
        {amounts
          .filter(([, amount], index) => index === 0 || amount > 0)
          .map(([label, amount]) => (
            <div key={label}>
              <dt className="text-muted-foreground">{label}</dt>
              <dd className="font-semibold tabular-nums">
                {formatMoney(amount, cancellation.currency)}
              </dd>
            </div>
          ))}
      </dl>
      {state === 'decide' && (
        <div className="space-y-1">
          <h4 className="font-medium">Condițiile acceptate la înscriere</h4>
          {cancellation.terms.length > 0 ? (
            cancellation.terms.map((term, index) => (
              <p key={index} className="text-muted-foreground wrap-anywhere whitespace-pre-line">
                {term}
              </p>
            ))
          ) : (
            <p className="text-muted-foreground">
              Nu sunt salvate condiții de restituire. Orice sumă reținută trebuie justificată.
            </p>
          )}
        </div>
      )}
      {state === 'decide' && (
        <p>Notează întâi ce se restituie, dacă e cazul. Restul se închide ca sumă reținută.</p>
      )}
      {cancellation.owed > 0 && <ConfirmReturn cancellation={cancellation} />}
    </section>
  )
}

function eventTitle(entry: CancellationEvent, currency: string) {
  const amount = formatMoney(entry.amount ?? 0, currency)
  if (entry.event === 'cancelled') return 'Înscriere anulată'
  if (entry.event === 'organizer_cancelled') return 'Anulată și de organizator'
  if (entry.event === 'retained') return `Sumă reținută: ${amount}`
  if (entry.event === 'refund_confirmed') return `Banii au fost dați: ${amount}`
  if (entry.status === 'succeeded') return `Restituire ${amount}`
  if (entry.status === 'pending') return `De restituit ${amount}`
  return `Restituire nereușită ${amount}`
}

export function CancellationHistory({ cancellation }: { cancellation: CampCancellation }) {
  return cancellation.history.map((entry, index) => (
    <li key={`${entry.event}:${entry.refundId ?? ''}:${index}`}>
      <span className="font-medium">{eventTitle(entry, cancellation.currency)}</span>
      <span className="text-muted-foreground block">
        {whenLabel(entry.at)} · {eventAuthor(entry)}
      </span>
      {entry.reason && <span className="block wrap-anywhere">„{entry.reason}”</span>}
    </li>
  ))
}

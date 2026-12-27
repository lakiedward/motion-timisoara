import { useRef, useState } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { Info } from 'lucide-react'
import { toast } from 'sonner'

import { ADMIN_AUDIT_QUERY_KEY } from '@/api/audit/admin-audit'
import {
  ADMIN_PAYMENTS_QUERY_KEY,
  refundPayment,
  type PaymentSource,
} from '@/api/payments/admin-payments'
import { CAMP_CANCELLATIONS_QUERY_KEY } from '@/api/payments/camp-cancellations'
import { CASH_PAYMENTS_QUERY_KEY } from '@/api/payments/cash-payments'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { ConfirmDialog } from '@/components/ui/confirm-dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { formatMoney } from '@/lib/money'
import { cn } from '@/lib/utils'
import { REASON_HINT, parseRonInput } from './payment-history'

const TOUCH = 'h-touch-target min-h-touch-target lg:h-9 lg:min-h-9'
const PILL = 'h-touch-target min-h-touch-target shrink-0 rounded-full lg:h-9 lg:min-h-9'

export type RefundTarget = {
  source: PaymentSource
  id: string
  left: number
  currency: string
  recipient: string
  summary: string
  note: string
  byCard: boolean
  canCancel: boolean
  organizerSees?: boolean
}

export function RefundForm({ target, onDone }: { target: RefundTarget; onDone: () => void }) {
  const queryClient = useQueryClient()
  const { left, currency } = target
  const [mode, setMode] = useState<'full' | 'partial'>('full')
  const [amountText, setAmountText] = useState('')
  const [reason, setReason] = useState('')
  const [cancelEnrollment, setCancelEnrollment] = useState(false)
  const [confirming, setConfirming] = useState(false)
  const [touched, setTouched] = useState(false)
  const sent = useRef(false)

  const amount = mode === 'full' ? left : parseRonInput(amountText)
  const amountError =
    mode === 'partial' && touched
      ? amount === null
        ? 'Scrie o sumă în lei, de exemplu 120 sau 120,50.'
        : amount > left
          ? `Poți rambursa cel mult ${formatMoney(left, currency)}.`
          : null
      : null
  const reasonError =
    touched && reason.trim().length < 3 ? 'Scrie motivul (minim 3 caractere).' : null
  const valid = amount !== null && amount > 0 && amount <= left && reason.trim().length >= 3
  const canCancel = target.canCancel && amount === left

  const refund = useMutation({
    mutationFn: refundPayment,
    onSuccess: (result) => {
      setConfirming(false)
      toast.success(
        result.status === 'succeeded'
          ? 'Rambursarea s-a făcut.'
          : 'Rambursarea a pornit. Starea se actualizează când răspunde Stripe.',
      )
      onDone()
    },
    onError: (error: Error) => {
      sent.current = false
      setConfirming(false)
      toast.error(error.message || 'Nu am putut face rambursarea.')
    },
    onSettled: () => {
      void queryClient.invalidateQueries({ queryKey: ADMIN_PAYMENTS_QUERY_KEY })
      void queryClient.invalidateQueries({ queryKey: CASH_PAYMENTS_QUERY_KEY })
      void queryClient.invalidateQueries({ queryKey: CAMP_CANCELLATIONS_QUERY_KEY })
      void queryClient.invalidateQueries({ queryKey: ADMIN_AUDIT_QUERY_KEY })
    },
  })

  const submit = () => {
    setTouched(true)
    if (valid) setConfirming(true)
  }

  return (
    <section aria-labelledby="refund-title" className="bg-card space-y-4 rounded-xl border p-4">
      <h3 id="refund-title" className="font-display font-semibold">
        Rambursează
      </h3>
      <div role="group" aria-label="Cât rambursezi" className="flex flex-wrap gap-2">
        <Button
          type="button"
          variant={mode === 'full' ? 'default' : 'outline'}
          aria-pressed={mode === 'full'}
          className={PILL}
          onClick={() => setMode('full')}
        >
          Tot ({formatMoney(left, currency)})
        </Button>
        <Button
          type="button"
          variant={mode === 'partial' ? 'default' : 'outline'}
          aria-pressed={mode === 'partial'}
          className={PILL}
          onClick={() => setMode('partial')}
        >
          Parțial
        </Button>
      </div>
      {mode === 'partial' && (
        <div className="grid gap-1.5">
          <Label htmlFor="refund-amount">Sumă (lei)</Label>
          <Input
            id="refund-amount"
            inputMode="decimal"
            autoComplete="off"
            value={amountText}
            onChange={(e) => setAmountText(e.target.value)}
            aria-invalid={!!amountError}
            aria-describedby={amountError ? 'refund-amount-error' : undefined}
          />
          {amountError && (
            <p id="refund-amount-error" className="text-destructive text-sm">
              {amountError}
            </p>
          )}
        </div>
      )}
      <div className="grid gap-1.5">
        <Label htmlFor="refund-reason">Motiv (apare în istoric)</Label>
        <Textarea
          id="refund-reason"
          maxLength={500}
          value={reason}
          onChange={(e) => setReason(e.target.value)}
          aria-invalid={!!reasonError}
          aria-describedby={
            reasonError ? 'refund-reason-hint refund-reason-error' : 'refund-reason-hint'
          }
        />
        <p id="refund-reason-hint" className="text-muted-foreground text-xs">
          {target.organizerSees && 'Organizatorul vede motivul și numele tău. '}
          {REASON_HINT}
        </p>
        {reasonError && (
          <p id="refund-reason-error" className="text-destructive text-sm">
            {reasonError}
          </p>
        )}
      </div>
      {canCancel && (
        <label className="flex min-h-touch-target cursor-pointer items-start gap-3 text-sm">
          <Checkbox
            className="mt-0.5"
            checked={cancelEnrollment}
            onChange={(e) => setCancelEnrollment(e.target.checked)}
          />
          <span>Anulează și înscrierea (participantul nu mai apare la prezență)</span>
        </label>
      )}
      <p className="text-muted-foreground flex items-start gap-2 text-sm">
        <Info aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
        <span>{target.note}</span>
      </p>
      <Button
        type="button"
        variant="destructive"
        className={cn(TOUCH, 'w-full')}
        disabled={refund.isPending}
        onClick={submit}
      >
        {amount && amount <= left ? `Rambursează ${formatMoney(amount, currency)}` : 'Rambursează'}
      </Button>
      <ConfirmDialog
        open={confirming}
        onOpenChange={setConfirming}
        title={`Rambursezi ${amount ? formatMoney(amount, currency) : ''} către ${target.recipient}?`}
        description={`${target.summary}. ${
          target.byCard ? 'Stripe nu poate anula o rambursare trimisă.' : ''
        }${canCancel && cancelEnrollment ? ' Înscrierea se anulează.' : ''}`}
        confirmLabel="Da, rambursează"
        destructive
        pending={refund.isPending}
        onConfirm={() => {
          if (!amount || sent.current) return
          sent.current = true
          refund.mutate({
            source: target.source,
            id: target.id,
            amount,
            reason: reason.trim(),
            cancelEnrollment: canCancel && cancelEnrollment,
          })
        }}
      />
    </section>
  )
}

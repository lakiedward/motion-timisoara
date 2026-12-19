import { useState } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { RotateCcw } from 'lucide-react'
import { toast } from 'sonner'

import {
  ADMIN_PAYMENTS_QUERY_KEY,
  type AdminPayment,
  type AdminRefund,
} from '@/api/payments/admin-payments'
import type { CampCancellation } from '@/api/payments/camp-cancellations'
import { CASH_PAYMENTS_QUERY_KEY, confirmCashPayment } from '@/api/payments/cash-payments'
import { ADMIN_AUDIT_QUERY_KEY } from '@/api/audit/admin-audit'
import { confirmCampInstallment } from '@/api/camp-deposit'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { ConfirmDialog } from '@/components/ui/confirm-dialog'
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from '@/components/ui/sheet'
import { formatMoney } from '@/lib/money'
import { CancelEnrollmentForm } from './CancelEnrollmentForm'
import { CancellationDetails, CancellationHistory } from './CancellationDetails'
import { RefundForm } from './RefundForm'
import { RetainForm } from './RetainForm'
import {
  CASH_REFUND_NOTE,
  bringIntoView,
  cardLabel,
  describe,
  listAmount,
  paymentTime,
  receiverLabel,
  refundableAmount,
  statusLabel,
  statusOf,
  statusVariant,
  whenLabel,
} from './payment-history'

const TOUCH = 'h-touch-target min-h-touch-target lg:h-9 lg:min-h-9'

const REFUND_STATUS: Record<AdminRefund['status'], string> = {
  pending: 'În curs',
  succeeded: 'Finalizată',
  failed: 'Eșuată',
  canceled: 'Anulată',
  requires_action: 'Așteaptă acțiune',
}

function feeNote(payment: AdminPayment) {
  if (payment.method === 'CASH') {
    return CASH_REFUND_NOTE
  }
  if (payment.source === 'SUBSCRIPTION_INVOICE') {
    return 'Banii se întorc pe card în 5–10 zile lucrătoare. Costul Stripe al abonamentului rămâne al platformei.'
  }
  if (!payment.transferred) {
    return 'Banii se întorc pe card în 5–10 zile lucrătoare. Plata a intrat în contul Motion România, pentru că organizatorul nu avea plățile Stripe active, așa că suma iese din contul platformei. Costul Stripe nu se întoarce la rambursare.'
  }
  const back = 'Banii se întorc pe card în 5–10 zile lucrătoare.'
  if (payment.receiver_kind === 'CLUB') {
    return `${back} Partea clubului ${payment.receiver_name} se retrage din contul Stripe al clubului. Costul Stripe nu se întoarce la rambursare: îl suportă clubul.`
  }
  if (payment.receiver_kind === 'COACH') {
    return `${back} Partea antrenorului ${payment.receiver_name} se retrage din contul Stripe al antrenorului. Costul Stripe nu se întoarce la rambursare: îl suportă antrenorul.`
  }
  if (payment.receiver_kind === 'UNKNOWN') {
    return `${back} Partea organizatorului se retrage din contul Stripe care a primit plata, dar acel cont nu e al niciunui club sau antrenor din Motion. Verifică în Stripe înainte să rambursezi.`
  }
  return `${back} Partea lui ${payment.receiver_name} se retrage din contul lui Stripe. Costul Stripe nu se întoarce la rambursare: îl suportă antrenorul sau clubul.`
}

function organizerAfterRefunds(payment: AdminPayment) {
  const payout = payment.organizer_payout_amount
  if (payout == null || payment.amount_refunded <= 0) return payout
  return payout - payment.amount_refunded
}

function unsettled(payment: AdminPayment) {
  return payment.stripe_fee_amount == null && payment.platform_fee_amount != null
}

function withheld(
  payment: AdminPayment,
  amount: number | null | undefined,
  bound: 'cel mult' | 'cel puțin',
) {
  if (amount == null) return null
  const value =
    amount < 0
      ? `−${formatMoney(-amount, payment.currency)} (costul Stripe rămâne la organizator)`
      : formatMoney(amount, payment.currency)
  return payment.stripe_fee_amount == null ? `${bound} ${value}` : value
}

function refundAuthor(refund: AdminRefund) {
  if (refund.origin === 'STRIPE') return 'din Stripe'
  if (refund.origin === 'ORGANIZER')
    return refund.admin_name ? `${refund.admin_name} (organizator)` : 'Organizator'
  return refund.admin_name ?? 'Administrator'
}

function History({
  payment,
  cancellation,
}: {
  payment: AdminPayment
  cancellation?: CampCancellation
}) {
  return (
    <section aria-labelledby="payment-history-title" className="space-y-2">
      <h3 id="payment-history-title" className="font-display font-semibold">
        Istoric
      </h3>
      <ol className="space-y-3 border-l pl-4 text-sm">
        <li>
          <span className="font-medium">
            {payment.status === 'FAILED'
              ? 'Plată eșuată'
              : payment.status === 'PENDING'
                ? payment.deposit_paid_at
                  ? 'Înscriere cu avans'
                  : 'Înscriere, plata nu e încă încasată'
                : 'Plată încasată'}
          </span>
          <span className="text-muted-foreground block">{whenLabel(paymentTime(payment))}</span>
        </li>
        {cancellation && <CancellationHistory cancellation={cancellation} />}
        {(cancellation ? [] : payment.refunds).map((refund) => (
          <li key={refund.id}>
            <span className="flex flex-wrap items-center gap-2 font-medium">
              Rambursare {formatMoney(refund.amount, payment.currency)}
              <Badge
                variant={
                  refund.status === 'succeeded'
                    ? 'success'
                    : refund.status === 'failed'
                      ? 'destructive'
                      : 'outline'
                }
              >
                {payment.method === 'CASH' && refund.status === 'pending'
                  ? 'De restituit'
                  : REFUND_STATUS[refund.status]}
              </Badge>
            </span>
            <span className="text-muted-foreground block">
              {whenLabel(refund.created_at)} · {refundAuthor(refund)}
            </span>
            <span className="block wrap-anywhere">„{refund.reason}”</span>
            {refund.failure_reason && (
              <span className="text-destructive block text-xs">{refund.failure_reason}</span>
            )}
            {refund.cancel_enrollment && (
              <span className="text-muted-foreground block text-xs">
                Înscrierea a fost anulată.
              </span>
            )}
          </li>
        ))}
      </ol>
    </section>
  )
}

function CashConfirm({ payment }: { payment: AdminPayment }) {
  const queryClient = useQueryClient()
  const [open, setOpen] = useState(false)
  const part = payment.deposit_amount ? (payment.deposit_paid_at ? 'BALANCE' : 'DEPOSIT') : null
  const due =
    part === 'DEPOSIT' ? payment.deposit_amount : part ? payment.balance_amount : payment.amount
  const confirm = useMutation({
    mutationFn: (id: string) => (part ? confirmCampInstallment(id, part) : confirmCashPayment(id)),
    onSuccess: () => {
      setOpen(false)
      toast.success(
        part === 'DEPOSIT'
          ? 'Avans confirmat.'
          : 'Încasarea a fost confirmată. Înscrierea este activă.',
      )
    },
    onError: (error: Error) => toast.error(error.message || 'Nu am putut confirma încasarea.'),
    onSettled: () => {
      void queryClient.invalidateQueries({ queryKey: ADMIN_PAYMENTS_QUERY_KEY })
      void queryClient.invalidateQueries({ queryKey: CASH_PAYMENTS_QUERY_KEY })
      void queryClient.invalidateQueries({ queryKey: ADMIN_AUDIT_QUERY_KEY })
    },
  })
  if (
    !due ||
    due < 0 ||
    (part &&
      (payment.kind !== 'CAMP' ||
        payment.enrollment_status === 'CANCELLED' ||
        payment.deposit_paid_at === undefined ||
        !payment.balance_amount))
  )
    return null
  return (
    <>
      <Button type="button" className={TOUCH} onClick={() => setOpen(true)}>
        {part === 'DEPOSIT' ? 'Confirmă avansul' : part ? 'Confirmă soldul' : 'Confirmă încasarea'}
      </Button>
      <ConfirmDialog
        open={open}
        onOpenChange={setOpen}
        title={`S-au primit ${formatMoney(due, payment.currency)} de la ${payment.payer_name ?? 'plătitor'}?`}
        description={
          part
            ? 'Confirmă doar dacă organizatorul a primit suma pentru această tranșă.'
            : 'Confirmă numai după ce organizatorul a primit banii. Înscrierea devine activă imediat.'
        }
        confirmLabel="Da, banii au fost primiți"
        pending={confirm.isPending}
        onConfirm={() => confirm.mutate(payment.id)}
      />
    </>
  )
}

function amountTitle(payment: AdminPayment) {
  if (!payment.deposit_amount) return 'Sumă'
  return listAmount(payment) === payment.amount ? 'Preț total' : 'Avans încasat'
}

export function PaymentDetailSheet({
  payment,
  cancellation,
  onClose,
}: {
  payment: AdminPayment | null
  cancellation?: CampCancellation
  onClose: () => void
}) {
  const [refunding, setRefunding] = useState(false)
  const [cancelling, setCancelling] = useState(false)
  const close = () => {
    setRefunding(false)
    setCancelling(false)
    onClose()
  }
  const left = payment ? refundableAmount(payment) : 0
  const canCancelCamp =
    !!payment?.deposit_amount &&
    payment.kind === 'CAMP' &&
    (payment.enrollment_status === 'PENDING' || payment.enrollment_status === 'ACTIVE')
  const lines: [string, string | null][] = payment
    ? [
        [
          'Avans',
          payment.deposit_amount ? formatMoney(payment.deposit_amount, payment.currency) : null,
        ],
        ['Avans primit la', payment.deposit_paid_at ? whenLabel(payment.deposit_paid_at) : null],
        [
          'Încasat net',
          payment.deposit_amount && payment.collected_amount != null
            ? formatMoney(payment.collected_amount, payment.currency)
            : null,
        ],
        [
          'Rest de plată',
          payment.deposit_amount && payment.balance_amount != null
            ? formatMoney(payment.balance_amount, payment.currency)
            : null,
        ],
        [
          'Cine a plătit',
          [payment.payer_name, payment.payer_email].filter(Boolean).join(' · ') || null,
        ],
        [
          'Participant',
          payment.participant_name
            ? `${payment.participant_name}${payment.is_adult ? ' (adult)' : ''}`
            : null,
        ],
        ['Pentru', describe(payment)],
        ['Metodă', payment.method === 'CARD' ? `Card prin Stripe · ${cardLabel(payment)}` : 'Cash'],
        ['Când', whenLabel(paymentTime(payment))],
        ['Banii merg la', receiverLabel(payment)],
        [
          'Cost Stripe al plății',
          payment.stripe_fee_amount != null
            ? formatMoney(payment.stripe_fee_amount, payment.currency)
            : null,
        ],
        [
          'Cost Stripe reținut de platformă',
          withheld(payment, payment.platform_fee_amount, 'cel mult'),
        ],
        [
          payment.amount_refunded > 0
            ? 'Ajunge la organizator după rambursări'
            : 'Ajunge la organizator',
          withheld(payment, organizerAfterRefunds(payment), 'cel puțin'),
        ],
        ['Referință Stripe', payment.gateway_ref],
      ]
    : []

  return (
    <Sheet open={!!payment} onOpenChange={(open) => !open && close()}>
      <SheetContent className="w-full overflow-y-auto sm:max-w-md">
        {payment && (
          <>
            <SheetHeader>
              <SheetTitle className="font-display pr-8 wrap-anywhere">
                {payment.payer_name ?? 'Plătitor necunoscut'}
              </SheetTitle>
              <SheetDescription>{describe(payment)}</SheetDescription>
            </SheetHeader>
            <div className="flex flex-col gap-5 px-4 pb-6">
              <div className="bg-muted/40 rounded-xl border px-4 py-3">
                <div className="flex items-center justify-between gap-3">
                  <p className="text-muted-foreground text-sm">{amountTitle(payment)}</p>
                  <Badge variant={statusVariant(payment)}>{statusLabel(payment)}</Badge>
                </div>
                <p className="font-display text-3xl font-extrabold tabular-nums">
                  {formatMoney(listAmount(payment), payment.currency)}
                </p>
                {payment.refund_due && left > 0 && (
                  <p className="mt-1 text-sm font-medium">
                    Banii au ajuns după ce înscrierea a fost anulată. Rambursează{' '}
                    {formatMoney(left, payment.currency)}.
                  </p>
                )}
                {payment.amount_refunded > 0 && (
                  <p className="text-muted-foreground text-sm">
                    Rambursat {formatMoney(payment.amount_refunded, payment.currency)} · rămas{' '}
                    {formatMoney(
                      payment.collected_amount ?? payment.amount - payment.amount_refunded,
                      payment.currency,
                    )}
                  </p>
                )}
              </div>
              {!!payment.deposit_amount && statusOf(payment) === 'cash' && (
                <CashConfirm
                  key={JSON.stringify([
                    payment.id,
                    payment.deposit_paid_at,
                    payment.deposit_amount,
                    payment.balance_amount,
                  ])}
                  payment={payment}
                />
              )}
              {cancellation && <CancellationDetails cancellation={cancellation} />}
              <dl className="grid gap-3 text-sm">
                {lines
                  .filter((line): line is [string, string] => !!line[1])
                  .map(([label, value]) => (
                    <div key={label} className="grid gap-0.5">
                      <dt className="text-muted-foreground">{label}</dt>
                      <dd className="font-medium wrap-anywhere">{value}</dd>
                    </div>
                  ))}
              </dl>
              {unsettled(payment) && (
                <p className="text-muted-foreground text-xs">
                  Sumele finale apar după decontarea Stripe.
                </p>
              )}
              <History payment={payment} cancellation={cancellation} />
              {!payment.deposit_amount && statusOf(payment) === 'cash' && (
                <CashConfirm key={payment.id} payment={payment} />
              )}

              {left > 0 &&
                (refunding ? (
                  <div ref={bringIntoView} className="scroll-mb-4">
                    <RefundForm
                      key={payment.id}
                      target={{
                        source: payment.source,
                        id: payment.id,
                        left,
                        currency: payment.currency,
                        recipient: payment.payer_name ?? 'plătitor',
                        summary: `${describe(payment)} · ${cardLabel(payment)}`,
                        note: feeNote(payment),
                        byCard: payment.method === 'CARD',
                        canCancel:
                          payment.source === 'PAYMENT' &&
                          !payment.deposit_amount &&
                          payment.enrollment_status !== 'CANCELLED',
                        organizerSees: !!payment.deposit_amount,
                      }}
                      onDone={close}
                    />
                  </div>
                ) : (
                  <Button
                    type="button"
                    variant="outline"
                    className={TOUCH}
                    onClick={() => setRefunding(true)}
                  >
                    <RotateCcw aria-hidden="true" className="size-4" /> Rambursează
                  </Button>
                ))}
              {cancellation && (
                <RetainForm
                  key={`retain:${cancellation.enrollmentId}:${cancellation.undecided}`}
                  cancellation={cancellation}
                  onDone={close}
                />
              )}
              {canCancelCamp &&
                (cancelling ? (
                  <CancelEnrollmentForm key={payment.id} payment={payment} onDone={close} />
                ) : (
                  <Button
                    type="button"
                    variant="outline"
                    className={TOUCH}
                    onClick={() => setCancelling(true)}
                  >
                    Anulează înscrierea
                  </Button>
                ))}
            </div>
          </>
        )}
      </SheetContent>
    </Sheet>
  )
}

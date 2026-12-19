import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Link } from 'react-router-dom'

import type { EnrollmentRow } from '@/api/account'
import {
  CAMP_CANCELLATIONS_QUERY_KEY,
  getCampCancellations,
} from '@/api/payments/camp-cancellations'
import { getAcceptedDepositTerms } from '@/api/accepted-deposit-terms'
import { Button } from '@/components/ui/button'
import { bucharestDate } from '@/lib/course-packages/package-days'
import { formatMoney } from '@/lib/money'
import { CancelEnrollmentDialog } from './CancelEnrollmentDialog'
import {
  collectedAmount,
  depositPayment,
  laterCampCancellation,
  owedLine,
  returnedLine,
} from './cancellation-status'
import { questions, readTerms, type DepositTerms } from '../terms/deposit-terms'

const WITHDRAWAL_QUESTIONS = ['cancellation', 'refund'] as const

function acceptedTerms(value: unknown): DepositTerms {
  return readTerms({ deposit_terms: value }).depositTerms
}

export function ParticipantCancelButton({
  e,
  participant,
}: {
  e: EnrollmentRow
  participant: string
}) {
  const [open, setOpen] = useState(false)
  const payment = depositPayment(e)
  const ended = e.offer?.schedule?.type === 'period' && e.offer.schedule.end < bucharestDate()
  if (!payment || ended || !['ACTIVE', 'PENDING'].includes(e.status)) return null
  return (
    <>
      <Button
        type="button"
        variant="ghost"
        className="text-destructive min-h-touch-target relative mt-2 w-full"
        onClick={() => setOpen(true)}
      >
        Anulează înscrierea
      </Button>
      {open ? (
        <ParticipantCancelDialog
          e={e}
          participant={participant}
          payment={payment}
          onClose={() => setOpen(false)}
        />
      ) : null}
    </>
  )
}

function ParticipantCancelDialog({
  e,
  participant,
  payment,
  onClose,
}: {
  e: EnrollmentRow
  participant: string
  payment: NonNullable<ReturnType<typeof depositPayment>>
  onClose: () => void
}) {
  const collected = collectedAmount(payment)
  const terms = useQuery({
    queryKey: ['accepted-deposit-terms', payment.id],
    queryFn: async () => acceptedTerms(await getAcceptedDepositTerms(payment.id)),
    enabled: collected > 0,
    retry: false,
  })
  const whose = participant === 'Tu' ? 'Înscrierea ta' : `Înscrierea lui ${participant}`
  const written = WITHDRAWAL_QUESTIONS.filter((key) => terms.data?.[key])

  return (
    <CancelEnrollmentDialog
      enrollmentId={e.id}
      title="Anulezi înscrierea la tabără?"
      confirmDisabled={collected > 0 && !terms.isSuccess}
      refusedHint="Scrie-i organizatorului. Drepturile tale prevăzute de lege rămân valabile."
      onClose={onClose}
    >
      <p>
        {whose} la „{e.offerTitle ?? 'tabără'}” se anulează imediat, iar locul se eliberează.{' '}
        {collected === 0 ? 'Nu ai plătit nimic, deci nu ai nimic de recuperat. ' : ''}
        Nu poți reveni asupra anulării.
      </p>
      {collected > 0 ? (
        <>
          <p>
            Ai plătit <strong>{formatMoney(collected, payment.currency)}</strong>. Banii nu se
            restituie automat.{' '}
            {terms.isSuccess
              ? terms.data.refund
                ? 'Suma pe care o primești înapoi se stabilește după condițiile acceptate la înscriere.'
                : 'La înscriere nu a fost stabilită o sumă care se reține la retragere. Dacă organizatorul vrea să rețină o parte, trebuie să îți explice cât și de ce.'
              : ''}{' '}
            Îți comunicăm suma și motivul.
          </p>
          {terms.isError ? (
            <div role="alert" className="bg-destructive/10 grid gap-2 rounded-md p-3">
              <p className="text-destructive">
                Nu am putut încărca condițiile acceptate la înscriere. Încearcă din nou.
              </p>
              <Button type="button" variant="outline" onClick={() => void terms.refetch()}>
                Reîncearcă
              </Button>
            </div>
          ) : terms.isLoading ? (
            <p role="status" className="text-muted-foreground">
              Se încarcă condițiile acceptate…
            </p>
          ) : written.length ? (
            <dl className="bg-muted space-y-2 rounded-md p-3">
              {written.map((key) => (
                <div key={key}>
                  <dt className="font-medium">{questions[key]}</dt>
                  <dd className="wrap-anywhere whitespace-pre-wrap">{terms.data?.[key]}</dd>
                </div>
              ))}
            </dl>
          ) : null}
          <p>
            Dacă organizatorul a anulat tabăra, nu anula tu înscrierea. Primești înapoi tot ce ai
            plătit. Scrie-i organizatorului sau nouă.
          </p>
        </>
      ) : null}
    </CancelEnrollmentDialog>
  )
}

export function ParticipantRefund({ e }: { e: EnrollmentRow }) {
  const payment = depositPayment(e)
  const collected = payment ? collectedAmount(payment) : 0
  const cancellations = useQuery({
    queryKey: CAMP_CANCELLATIONS_QUERY_KEY,
    queryFn: getCampCancellations,
    enabled: collected > 0,
  })
  if (!payment) return null
  if (collected === 0)
    return <p className="text-sm">Nu ai plătit nimic, deci nu ai nimic de recuperat.</p>

  const paid = formatMoney(collected, payment.currency)
  if (cancellations.isError)
    return (
      <div role="alert" className="relative space-y-2 text-sm">
        <p>Ai plătit {paid}. Nu am putut încărca situația restituirii.</p>
        <Button type="button" variant="outline" onClick={() => void cancellations.refetch()}>
          Reîncearcă
        </Button>
      </div>
    )
  const row = cancellations.data?.find((item) => item.enrollmentId === e.id)
  if (!row) return <p className="text-sm">Ai plătit {paid}.</p>

  const owed = owedLine(row)
  const returned = returnedLine(row)
  return (
    <div className="relative space-y-1 text-sm">
      {owed ? <p className="font-semibold">{owed}</p> : null}
      {owed && row.cancelledBy === 'ORGANIZER' && row.reason ? (
        <p className="wrap-anywhere">Motiv: {row.reason}</p>
      ) : null}
      {returned ? <p className="font-semibold">{returned}</p> : null}
      {laterCampCancellation(row) ? <p>{laterCampCancellation(row)}.</p> : null}
      {row.retained > 0 ? (
        <p className="wrap-anywhere">
          Reținut de organizator: {formatMoney(row.retained, row.currency)}.
          {row.retainedReason ? ` Motiv: ${row.retainedReason}` : ''}
        </p>
      ) : null}
      {row.undecided > 0 ? (
        <p>
          {row.returned > 0
            ? `Restul de ${formatMoney(row.undecided, row.currency)} este în curs de stabilire.`
            : `Ai plătit ${paid}. Restituirea este în curs de stabilire.`}
        </p>
      ) : null}
      {row.retained > 0 ? (
        <p className="text-muted-foreground">
          Ai plătit {paid}. Dacă nu ești de acord,{' '}
          <Link className="text-primary underline underline-offset-4" to="/contact">
            scrie-ne din pagina de contact
          </Link>
          .
        </p>
      ) : null}
    </div>
  )
}

import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'

import {
  CAMP_CANCELLATIONS_QUERY_KEY,
  confirmCampRefund,
  getCampCancellations,
  type CampCancellation,
} from '@/api/payments/camp-cancellations'
import { Button } from '@/components/ui/button'
import { ConfirmDialog } from '@/components/ui/confirm-dialog'
import { StatusView } from '@/components/ui/status-view'
import { formatMoney } from '@/lib/money'
import { CancelEnrollmentDialog } from './CancelEnrollmentDialog'
import {
  canRecordCampCancellation,
  cancelledLine,
  laterCampCancellation,
  owedLine,
  returnedLine,
} from './cancellation-status'

export function OrganizerCancellations({ campId }: { campId: string }) {
  const qc = useQueryClient()
  const [toConfirm, setToConfirm] = useState<CampCancellation | null>(null)
  const [toRecord, setToRecord] = useState<CampCancellation | null>(null)
  const cancellations = useQuery({
    queryKey: CAMP_CANCELLATIONS_QUERY_KEY,
    queryFn: getCampCancellations,
  })
  const confirm = useMutation({
    mutationFn: (refundId: string) => confirmCampRefund(refundId),
    onSuccess: (changed) => {
      setToConfirm(null)
      toast.success(changed ? 'Restituirea a fost confirmată.' : 'Restituirea era deja confirmată.')
    },
    onError: (error) => toast.error(error.message),
    onSettled: () => void qc.invalidateQueries({ queryKey: CAMP_CANCELLATIONS_QUERY_KEY }),
  })

  if (cancellations.isError)
    return (
      <StatusView
        state="error"
        title="Nu am putut încărca restituirile."
        text="Verifică conexiunea și încearcă din nou."
        onRetry={() => void cancellations.refetch()}
        className="mt-6"
      />
    )
  const rows = (cancellations.data ?? []).filter((row) => row.campId === campId)
  if (!rows.length) return null
  const owed = rows.filter((row) => row.owed > 0)
  const others = rows.filter((row) => row.owed <= 0)

  return (
    <section aria-label="Anulări și restituiri" className="mt-6 grid gap-3">
      {owed.length > 0 && (
        <>
          <h2 className="text-sm font-semibold">De restituit · {owed.length}</h2>
          <ul className="bg-card border-primary divide-y overflow-hidden rounded-xl border">
            {owed.map((row) => (
              <CancellationRow key={row.enrollmentId} row={row}>
                <Button
                  type="button"
                  className="min-h-touch-target w-full sm:w-auto"
                  disabled={confirm.isPending}
                  onClick={() => setToConfirm(row)}
                >
                  Am restituit banii
                </Button>
              </CancellationRow>
            ))}
          </ul>
        </>
      )}
      {others.length > 0 && (
        <details>
          <summary className="min-h-touch-target text-muted-foreground flex cursor-pointer items-center text-sm font-semibold">
            Alte înscrieri anulate · {others.length}
          </summary>
          <ul className="bg-card divide-y overflow-hidden rounded-xl border">
            {others.map((row) => (
              <CancellationRow key={row.enrollmentId} row={row}>
                {canRecordCampCancellation(row) && (
                  <Button
                    type="button"
                    variant="outline"
                    className="min-h-touch-target w-full sm:w-auto"
                    aria-label={`Am anulat tabăra, pentru ${row.participantName ?? 'participant'}`}
                    onClick={() => setToRecord(row)}
                  >
                    Am anulat tabăra
                  </Button>
                )}
              </CancellationRow>
            ))}
          </ul>
        </details>
      )}
      {toRecord && (
        <CancelEnrollmentDialog
          enrollmentId={toRecord.enrollmentId}
          title="Ai anulat toată tabăra?"
          reasonRequired
          confirmLabel="Da, am anulat tabăra"
          cancelLabel="Renunță"
          recordedMessage="Am notat că ai anulat tabăra."
          onClose={() => setToRecord(null)}
        >
          <p>
            {toRecord.participantName ?? 'Participantul'} s-a retras primul. Notezi că tabăra a fost
            anulată după aceea. Ambele anulări rămân în istoric, iar notarea nu se poate retrage.
          </p>
          <p>
            Nu se restituie nimic automat. Platforma stabilește ce mai are de primit, ținând cont de
            banii deja dați.
          </p>
        </CancelEnrollmentDialog>
      )}
      <ConfirmDialog
        open={toConfirm !== null}
        onOpenChange={(open) => !open && setToConfirm(null)}
        title={toConfirm ? `Ai dat banii înapoi pentru ${toConfirm.participantName}?` : ''}
        description={
          toConfirm
            ? `Confirm că am restituit ${formatMoney(toConfirm.owed, toConfirm.currency)}. Confirmă numai după ce ai dat banii. Confirmarea nu se poate anula.`
            : undefined
        }
        confirmLabel="Confirm restituirea"
        cancelLabel="Renunță"
        pending={confirm.isPending}
        onConfirm={() => toConfirm?.owedRefundId && confirm.mutate(toConfirm.owedRefundId)}
      />
    </section>
  )
}

function CancellationRow({
  row,
  children,
}: {
  key?: string
  row: CampCancellation
  children?: React.ReactNode
}) {
  return (
    <li className="flex flex-col gap-3 p-4 text-sm sm:flex-row sm:items-center sm:justify-between">
      <div className="min-w-0 space-y-1">
        <h3 className="font-semibold wrap-anywhere">{row.participantName}</h3>
        {owedLine(row) ? <p className="font-medium">{owedLine(row)}</p> : null}
        {returnedLine(row) ? <p>{returnedLine(row)}</p> : null}
        {row.retained > 0 ? (
          <p className="wrap-anywhere">
            Rămas la organizator: {formatMoney(row.retained, row.currency)}.
            {row.retainedReason ? ` Motiv: ${row.retainedReason}` : ''}
          </p>
        ) : null}
        {row.undecided > 0 ? (
          <p>Platforma stabilește ce se întâmplă cu {formatMoney(row.undecided, row.currency)}.</p>
        ) : null}
        <p className="text-muted-foreground">{cancelledLine(row)}</p>
        {laterCampCancellation(row) ? (
          <p className="text-muted-foreground">{laterCampCancellation(row)}</p>
        ) : null}
        {row.reason ? (
          <p className="text-muted-foreground wrap-anywhere">Motiv: {row.reason}</p>
        ) : null}
      </div>
      {children}
    </li>
  )
}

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
import { cn } from '@/lib/utils'
import { CancelEnrollmentDialog } from './CancelEnrollmentDialog'
import {
  canRecordCampCancellation,
  cancelledLine,
  laterCampCancellation,
  returnedLine,
} from './cancellation-status'

const SHORT_LIST = 3

export function OrganizerCancellations({ campId }: { campId: string }) {
  const qc = useQueryClient()
  const [toConfirm, setToConfirm] = useState<CampCancellation | null>(null)
  const [allOwed, setAllOwed] = useState(false)
  const [allOthers, setAllOthers] = useState(false)
  const [toRecord, setToRecord] = useState<CampCancellation | null>(null)
  const cancellations = useQuery({
    queryKey: CAMP_CANCELLATIONS_QUERY_KEY,
    queryFn: getCampCancellations,
  })
  const confirm = useMutation({
    networkMode: 'always',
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
            {(allOwed ? owed : owed.slice(0, SHORT_LIST)).map((row) => (
              <CancellationRow key={row.enrollmentId} row={row} compact>
                <Button
                  type="button"
                  className="min-h-touch-target shrink-0"
                  aria-label={`Am restituit banii, pentru ${row.participantName ?? 'participant'}`}
                  disabled={confirm.isPending}
                  onClick={() => setToConfirm(row)}
                >
                  Am restituit banii
                </Button>
              </CancellationRow>
            ))}
          </ul>
          <ShowAll shown={allOwed} count={owed.length} onShow={() => setAllOwed(true)} />
        </>
      )}
      {others.length > 0 && (
        <details>
          <summary className="min-h-touch-target text-muted-foreground flex cursor-pointer items-center text-sm font-semibold">
            Alte înscrieri anulate · {others.length}
          </summary>
          <ul className="bg-card divide-y overflow-hidden rounded-xl border">
            {(allOthers ? others : others.slice(0, SHORT_LIST)).map((row) => (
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
          <ShowAll shown={allOthers} count={others.length} onShow={() => setAllOthers(true)} />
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
      >
        {toConfirm?.reason ? (
          <p className="max-h-[30dvh] overflow-y-auto text-sm wrap-anywhere">
            Motivul anulării: {toConfirm.reason}
          </p>
        ) : null}
      </ConfirmDialog>
    </section>
  )
}

function ShowAll({ shown, count, onShow }: { shown: boolean; count: number; onShow: () => void }) {
  if (shown || count <= SHORT_LIST) return null
  return (
    <Button type="button" variant="ghost" className="min-h-touch-target w-full" onClick={onShow}>
      Vezi tot ({count})
    </Button>
  )
}

function CancellationRow({
  row,
  compact = false,
  children,
}: {
  key?: string
  row: CampCancellation
  compact?: boolean
  children?: React.ReactNode
}) {
  return (
    <li
      className={cn(
        'flex gap-3 text-sm',
        compact
          ? 'items-center justify-between px-4 py-2'
          : 'flex-col p-4 sm:flex-row sm:items-center sm:justify-between',
      )}
    >
      <div className={cn('min-w-0', !compact && 'space-y-1')}>
        <h3 className="font-semibold wrap-anywhere">{row.participantName}</h3>
        {compact ? (
          <p className="font-medium">
            {formatMoney(row.owed, row.currency)}
            {row.owed < row.collected ? ` din ${formatMoney(row.collected, row.currency)}` : ''}
          </p>
        ) : null}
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
        <p className={cn('text-muted-foreground', compact && 'text-xs')}>{cancelledLine(row)}</p>
        {laterCampCancellation(row) ? (
          <p className="text-muted-foreground">{laterCampCancellation(row)}</p>
        ) : null}
        {row.reason && !compact ? (
          <p className="text-muted-foreground wrap-anywhere">Motiv: {row.reason}</p>
        ) : null}
      </div>
      {children}
    </li>
  )
}

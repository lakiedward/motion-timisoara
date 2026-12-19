import { useId, useState, type ReactNode } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'

import {
  CAMP_CANCELLATIONS_QUERY_KEY,
  CAMP_DEPOSITS_QUERY_KEY,
  cancelCampEnrollment,
  UnconfirmedActionError,
} from '@/api/payments/camp-cancellations'
import { CASH_PAYMENTS_QUERY_KEY } from '@/api/payments/cash-payments'
import { ConfirmDialog } from '@/components/ui/confirm-dialog'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { cn } from '@/lib/utils'

const MIN_REASON = 3
const MAX_REASON = 500

export function CancelEnrollmentDialog({
  enrollmentId,
  title,
  reasonRequired = false,
  confirmDisabled = false,
  refusedHint,
  confirmLabel = 'Anulează înscrierea',
  cancelLabel = 'Păstrează înscrierea',
  recordedMessage = 'Înscrierea era deja anulată.',
  onClose,
  children,
}: {
  enrollmentId: string
  title: string
  reasonRequired?: boolean
  confirmDisabled?: boolean
  refusedHint?: string
  confirmLabel?: string
  cancelLabel?: string
  recordedMessage?: string
  onClose: () => void
  children: ReactNode
}) {
  const qc = useQueryClient()
  const fieldId = useId()
  const [reason, setReason] = useState('')
  const written = reason.trim().length
  const validReason = written ? written >= MIN_REASON : !reasonRequired

  const cancel = useMutation({
    networkMode: 'always',
    mutationFn: () => cancelCampEnrollment({ enrollmentId, reason: reason.trim() || undefined }),
    onSuccess: (result) => {
      toast.success(result.changed ? 'Înscrierea este anulată.' : recordedMessage)
      onClose()
    },
    onError: (error) => {
      if (error instanceof UnconfirmedActionError) toast.error(error.message)
    },
    onSettled: () => {
      for (const queryKey of [
        CAMP_CANCELLATIONS_QUERY_KEY,
        CAMP_DEPOSITS_QUERY_KEY,
        CASH_PAYMENTS_QUERY_KEY,
        ['enrollments'],
        ['inscrisii-taberei'],
      ])
        void qc.invalidateQueries({ queryKey })
    },
  })
  const refused = (cancel.error?.cause as { code?: string } | undefined)?.code === '22023'

  return (
    <ConfirmDialog
      open
      onOpenChange={(open) => !open && onClose()}
      title={title}
      confirmLabel={cancel.isPending ? 'Se salvează…' : confirmLabel}
      cancelLabel={cancelLabel}
      destructive
      pending={cancel.isPending}
      confirmDisabled={confirmDisabled || !validReason}
      onConfirm={() => cancel.mutate()}
    >
      <div
        className={cn(
          'grid gap-3 overflow-y-auto text-sm',
          cancel.isError ? 'max-h-[min(55dvh,calc(100dvh-26rem))]' : 'max-h-[55dvh]',
        )}
      >
        {children}
        <div className="grid gap-1.5">
          <Label htmlFor={fieldId}>{reasonRequired ? 'Motiv' : 'Motiv (opțional)'}</Label>
          <Textarea
            id={fieldId}
            className="min-h-16"
            value={reason}
            maxLength={MAX_REASON}
            disabled={cancel.isPending}
            aria-describedby={`${fieldId}-hint`}
            onChange={(event) => setReason(event.target.value)}
          />
          <p id={`${fieldId}-hint`} className="text-muted-foreground text-xs">
            Scrie pe scurt motivul. Nu scrie nume sau date medicale.
          </p>
        </div>
      </div>
      {cancel.isError ? (
        <div role="alert" className="bg-destructive/10 text-destructive rounded-md p-3 text-sm">
          <p>{cancel.error.message}</p>
          {refused && refusedHint ? <p>{refusedHint}</p> : null}
        </div>
      ) : null}
    </ConfirmDialog>
  )
}

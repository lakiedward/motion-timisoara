import { useId, useState } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'

import { rejectClub, withdrawClubApproval } from '@/api/admin'
import { ConfirmDialog } from '@/components/ui/confirm-dialog'
import { Textarea } from '@/components/ui/textarea'
import { DECISION_COPY, REASON_MAX, REASON_MIN, reasonLength, type ClubDecision } from './club-decision'

export function ClubDecisionDialog({
  club,
  decision,
  open,
  onOpenChange,
}: {
  club: { id: string; name: string } | null
  decision: ClubDecision
  open: boolean
  onOpenChange: (open: boolean) => void
}) {
  const qc = useQueryClient()
  const fieldId = useId()
  const [reason, setReason] = useState('')
  const [wasOpen, setWasOpen] = useState(open)
  const copy = DECISION_COPY[decision]

  if (open !== wasOpen) {
    setWasOpen(open)
    if (open) setReason('')
  }

  const save = useMutation({
    mutationFn: (input: { id: string; reason: string }) =>
      decision === 'reject'
        ? rejectClub(input.id, input.reason)
        : withdrawClubApproval(input.id, input.reason),
    onSuccess: () => {
      toast.success(`Clubul ${club?.name ?? ''} ${copy.done}.`)
      onOpenChange(false)
      void qc.invalidateQueries({ queryKey: ['admin-clubs'] })
      void qc.invalidateQueries({ queryKey: ['admin-stats'] })
    },
    onError: (error) => toast.error(error.message),
  })

  const length = reasonLength(reason)
  const valid = length >= REASON_MIN && length <= REASON_MAX

  return (
    <ConfirmDialog
      open={open}
      onOpenChange={onOpenChange}
      title={`${copy.title} ${club?.name ?? ''}?`}
      description={copy.text}
      confirmLabel={save.isPending ? copy.pending : copy.confirm}
      cancelLabel="Anulează"
      destructive
      pending={save.isPending}
      confirmDisabled={!valid}
      onConfirm={() => club && valid && save.mutate({ id: club.id, reason })}
    >
      <div className="grid gap-1.5">
        <label htmlFor={fieldId} className="text-foreground text-sm font-medium">
          Motivul (îl va vedea proprietarul)
        </label>
        <Textarea
          id={fieldId}
          value={reason}
          onChange={(event) => setReason(event.target.value)}
          aria-describedby={`${fieldId}-count`}
          aria-invalid={length > REASON_MAX || undefined}
        />
        <p id={`${fieldId}-count`} className="text-muted-foreground text-xs" aria-live="polite">
          {length < REASON_MIN
            ? `Cel puțin ${REASON_MIN} caractere (${length}/${REASON_MAX}).`
            : `${length}/${REASON_MAX} caractere.`}
        </p>
      </div>
    </ConfirmDialog>
  )
}

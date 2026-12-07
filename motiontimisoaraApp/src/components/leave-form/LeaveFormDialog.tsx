import { ConfirmDialog } from '@/components/ui/confirm-dialog'

export function LeaveFormDialog({
  open,
  onOpenChange,
  onLeave,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  onLeave: () => void
}) {
  return (
    <ConfirmDialog
      open={open}
      onOpenChange={onOpenChange}
      title="Renunți la modificări?"
      description="Ce ai schimbat și n-ai salvat se pierde."
      cancelLabel="Rămân"
      confirmLabel="Renunț"
      destructive
      onConfirm={onLeave}
    />
  )
}

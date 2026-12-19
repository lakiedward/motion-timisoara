import type { AdminPayment } from '@/api/payments/admin-payments'
import { Button } from '@/components/ui/button'
import { plural } from '@/lib/plural'

const TOUCH = 'h-touch-target min-h-touch-target lg:h-9 lg:min-h-9'

export function RefundDueNotice({
  due,
  failed,
  retrying,
  showing,
  onRetry,
  onToggle,
}: {
  due: AdminPayment[]
  failed: boolean
  retrying: boolean
  showing: boolean
  onRetry: () => void
  onToggle: () => void
}) {
  if (!failed && !showing && due.length === 0) return null
  const text = failed
    ? 'Nu am putut verifica plățile de rambursat.'
    : due.length > 0
      ? `${plural(due.length, 'plată așteaptă', 'plăți așteaptă')} rambursarea: banii au ajuns după anularea înscrierii.`
      : 'Toate plățile sunt rambursate.'
  return (
    <section
      aria-label="Plăți de rambursat"
      className="bg-card mb-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border px-4 py-3"
    >
      <p role="status" className="min-w-0 flex-1 text-sm font-medium">
        {text}
      </p>
      {failed && (
        <Button
          type="button"
          variant="outline"
          className={TOUCH}
          disabled={retrying}
          onClick={onRetry}
        >
          Încearcă din nou
        </Button>
      )}
      {(showing || !failed) && (
        <Button type="button" variant="outline" className={TOUCH} onClick={onToggle}>
          {showing ? 'Toate plățile' : 'Arată'}
        </Button>
      )}
    </section>
  )
}

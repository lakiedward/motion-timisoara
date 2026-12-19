import type { RefundDue } from '@/api/payments/refund-due'
import { Button } from '@/components/ui/button'
import { plural } from '@/lib/plural'

const TOUCH = 'h-touch-target min-h-touch-target lg:h-9 lg:min-h-9'

export function RefundDueNotice({
  due,
  failed,
  retrying,
  onRetry,
  onShow,
}: {
  due: RefundDue[]
  failed: boolean
  retrying: boolean
  onRetry: () => void
  onShow: () => void
}) {
  if (!failed && due.length === 0) return null
  return (
    <section
      aria-label="Plăți de rambursat"
      className="bg-card mb-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border px-4 py-3"
    >
      <p role="status" className="min-w-0 flex-1 text-sm font-medium">
        {failed
          ? 'Nu am putut verifica plățile de rambursat.'
          : `${plural(due.length, 'plată așteaptă', 'plăți așteaptă')} rambursarea: banii au ajuns după anularea înscrierii.`}
      </p>
      <Button
        type="button"
        variant="outline"
        className={TOUCH}
        disabled={failed && retrying}
        onClick={failed ? onRetry : onShow}
      >
        {failed ? 'Încearcă din nou' : 'Arată'}
      </Button>
    </section>
  )
}

import { useState } from 'react'

import type { CashPayment } from '@/api/payments/cash-payments'
import { Button } from '@/components/ui/button'
import { formatMoney } from '@/lib/money'
import { CancelEnrollmentDialog } from './CancelEnrollmentDialog'

export function OrganizerCancelButton({ name, payment }: { name: string; payment: CashPayment }) {
  const [open, setOpen] = useState(false)
  const collected = payment.collected_amount ?? 0
  return (
    <>
      <Button
        type="button"
        variant="ghost"
        className="text-destructive min-h-touch-target"
        aria-label={`Anulează înscrierea pentru ${name}`}
        onClick={() => setOpen(true)}
      >
        Anulează înscrierea
      </Button>
      {open ? (
        <CancelEnrollmentDialog
          enrollmentId={payment.enrollment_id}
          title={`Anulezi înscrierea lui ${name}?`}
          reasonRequired
          onClose={() => setOpen(false)}
        >
          {collected > 0 ? (
            <p>
              Trebuie să îi restitui tot ce a plătit:{' '}
              <strong>{formatMoney(collected, payment.currency)}</strong>.
            </p>
          ) : (
            <p>Nu a plătit nimic, deci nu ai ce să restitui.</p>
          )}
          <p>
            Locul se eliberează imediat, iar anularea nu se poate retrage. Dacă participantul vrea
            să se retragă, roagă-l să anuleze din contul lui; atunci se aplică condițiile acceptate
            la înscriere.
          </p>
        </CancelEnrollmentDialog>
      ) : null}
    </>
  )
}

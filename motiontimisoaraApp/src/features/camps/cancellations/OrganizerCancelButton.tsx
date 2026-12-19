import { useState } from 'react'

import type { CampDeposit } from '@/api/payments/camp-cancellations'
import { Button } from '@/components/ui/button'
import { formatMoney } from '@/lib/money'
import { CancelEnrollmentDialog } from './CancelEnrollmentDialog'

export function OrganizerCancelButton({
  name,
  deposit,
  onOpen,
}: {
  name: string
  deposit: CampDeposit
  onOpen: () => void
}) {
  const [open, setOpen] = useState(false)
  return (
    <>
      <Button
        type="button"
        variant="ghost"
        className="text-destructive min-h-touch-target"
        aria-label={`Anulează înscrierea pentru ${name}`}
        onClick={() => {
          onOpen()
          setOpen(true)
        }}
      >
        Anulează înscrierea
      </Button>
      {open ? (
        <CancelEnrollmentDialog
          enrollmentId={deposit.enrollmentId}
          title={`Anulezi înscrierea lui ${name}?`}
          reasonRequired
          onClose={() => setOpen(false)}
        >
          {deposit.collected > 0 ? (
            <p>
              Trebuie să îi restitui tot ce a plătit:{' '}
              <strong>{formatMoney(deposit.collected, deposit.currency)}</strong>.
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

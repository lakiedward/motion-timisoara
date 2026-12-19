import { useState } from 'react'
import { ChevronRight } from 'lucide-react'

import type { CampCancellation } from '@/api/payments/camp-cancellations'
import { Badge } from '@/components/ui/badge'
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from '@/components/ui/sheet'
import { StatusView } from '@/components/ui/status-view'
import { formatMoney } from '@/lib/money'
import { plural } from '@/lib/plural'
import { CancellationDetails, CancellationHistory } from './CancellationDetails'
import { RefundForm } from './RefundForm'
import { RetainForm } from './RetainForm'
import {
  RETURN_LABEL,
  openReturns,
  returnState,
  searchReturns,
  withdrawnLabel,
} from './camp-returns'
import { CASH_REFUND_NOTE, shortDay } from './payment-history'

function ReturnRow({ item, onOpen }: { item: CampCancellation; onOpen: () => void }) {
  const state = returnState(item)
  const amount = formatMoney(state === 'owed' ? item.owed : item.undecided, item.currency)
  const name = item.participantName ?? 'Participant necunoscut'
  return (
    <li>
      <button
        type="button"
        onClick={onOpen}
        aria-label={`${name}, ${item.campTitle}, ${RETURN_LABEL[state]} ${amount}`}
        className="hover:bg-secondary [&:hover]:bg-secondary focus-visible:outline-ring flex min-h-touch-target w-full cursor-pointer items-center gap-3 px-4 py-2.5 text-left text-sm focus-visible:outline-2 focus-visible:-outline-offset-2"
      >
        <span className="min-w-0 flex-1">
          <span className="block truncate font-semibold">{name}</span>
          <span className="block truncate">{item.campTitle}</span>
          <span className="text-muted-foreground block truncate text-xs">
            {item.cancelledAt ? `${shortDay(item.cancelledAt)} · ` : ''}
            {withdrawnLabel(item)}
          </span>
        </span>
        <span className="shrink-0 space-y-1 text-right">
          <span className="block font-bold tabular-nums">{amount}</span>
          <Badge variant="highlight">{RETURN_LABEL[state]}</Badge>
        </span>
        <ChevronRight aria-hidden="true" className="text-muted-foreground size-4 shrink-0" />
      </button>
    </li>
  )
}

export function CampReturns({
  cancellations,
  query,
}: {
  cancellations: CampCancellation[]
  query: string
}) {
  const [openId, setOpenId] = useState<string | null>(null)
  const rows = searchReturns(openReturns(cancellations), query)
  const open = cancellations.find((item) => item.enrollmentId === openId) ?? null
  const close = () => setOpenId(null)
  const searching = !!query.trim()

  return (
    <>
      {rows.length === 0 ? (
        <StatusView
          state="empty"
          title={searching ? 'Nimic pentru căutarea ta.' : 'Nu sunt bani de restituit.'}
          text={
            searching
              ? 'Caută după participant sau tabără.'
              : 'Înscrierile anulate cu bani încasați apar aici.'
          }
        />
      ) : (
        <>
          <p role="status" className="text-muted-foreground mb-3 text-sm">
            {plural(rows.length, 'înscriere anulată', 'înscrieri anulate')}, din toate perioadele
          </p>
          <ul
            aria-label="Înscrieri cu bani de restituit"
            className="bg-card divide-y overflow-hidden rounded-xl border"
          >
            {rows.map((item) => (
              <ReturnRow
                key={item.enrollmentId}
                item={item}
                onOpen={() => setOpenId(item.enrollmentId)}
              />
            ))}
          </ul>
        </>
      )}
      <Sheet open={!!open} onOpenChange={(next) => !next && close()}>
        <SheetContent className="w-full overflow-y-auto sm:max-w-md">
          {open && (
            <>
              <SheetHeader>
                <SheetTitle className="font-display pr-8 wrap-anywhere">
                  {open.participantName ?? 'Participant necunoscut'}
                </SheetTitle>
                <SheetDescription>Tabără · {open.campTitle}</SheetDescription>
              </SheetHeader>
              <div className="flex flex-col gap-5 px-4 pb-6">
                <CancellationDetails cancellation={open} />
                {open.undecided > 0 && (
                  <RefundForm
                    key={`${open.paymentId}:${open.undecided}`}
                    target={{
                      source: 'PAYMENT',
                      id: open.paymentId,
                      left: open.undecided,
                      currency: open.currency,
                      recipient: 'plătitor',
                      summary: `Tabără · ${open.campTitle} · Cash`,
                      note: CASH_REFUND_NOTE,
                      byCard: false,
                      canCancel: false,
                      organizerSees: true,
                    }}
                    onDone={close}
                  />
                )}
                <RetainForm
                  key={`retain:${open.enrollmentId}:${open.undecided}`}
                  cancellation={open}
                  onDone={close}
                />
                <section aria-labelledby="return-history-title" className="space-y-2">
                  <h3 id="return-history-title" className="font-display font-semibold">
                    Istoric
                  </h3>
                  <ol className="space-y-3 border-l pl-4 text-sm">
                    <CancellationHistory cancellation={open} />
                  </ol>
                </section>
              </div>
            </>
          )}
        </SheetContent>
      </Sheet>
    </>
  )
}

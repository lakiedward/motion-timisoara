import type { EnrollmentRow } from '@/api/account'
import type { CampCancellation } from '@/api/payments/camp-cancellations'
import { formatMoney } from '@/lib/money'

type DepositPayment = {
  amount: number
  status: string
  deposit_amount?: number
  deposit_paid_at?: string | null
}

const day = new Intl.DateTimeFormat('ro-RO', {
  day: 'numeric',
  month: 'long',
  year: 'numeric',
  timeZone: 'Europe/Bucharest',
})

export function depositPayment(e: EnrollmentRow) {
  return e.kind === 'CAMP' ? e.payments.find((p) => (p.deposit_amount ?? 0) > 0) : undefined
}

export function collectedAmount(payment: DepositPayment): number {
  if (['SUCCEEDED', 'PARTIAL', 'REFUNDED'].includes(payment.status)) return payment.amount
  return payment.deposit_paid_at ? (payment.deposit_amount ?? 0) : 0
}

export function owedLine(row: CampCancellation): string | null {
  if (row.owed <= 0) return null
  return `De restituit: ${formatMoney(row.owed, row.currency)} din ${formatMoney(row.collected, row.currency)}.`
}

export function returnedLine(row: CampCancellation): string | null {
  if (row.returned <= 0) return null
  const given = row.history
    .filter(
      (entry) =>
        entry.status === 'succeeded' &&
        (entry.event === 'refund' || entry.event === 'refund_confirmed'),
    )
    .map((entry) => entry.at)
    .sort()
    .at(-1)
  const amount = formatMoney(row.returned, row.currency)
  return given
    ? `Restituit: ${amount}, la ${day.format(new Date(given))}.`
    : `Restituit: ${amount}.`
}

export function canRecordCampCancellation(row: CampCancellation): boolean {
  return row.cancelledBy === 'PARTICIPANT' && !row.organizerCancelledAt
}

export function laterCampCancellation(row: CampCancellation): string | null {
  if (!row.organizerCancelledAt || row.cancelledBy === 'ORGANIZER') return null
  return `Tabăra a fost anulată de organizator, ${day.format(new Date(row.organizerCancelledAt))}`
}

export function cancelledLine(row: CampCancellation): string {
  const who =
    row.cancelledBy === 'PARTICIPANT'
      ? 'Anulată de participant'
      : row.cancelledBy === 'ORGANIZER'
        ? 'Anulată de organizator'
        : 'Anulată'
  return row.cancelledAt ? `${who}, ${day.format(new Date(row.cancelledAt))}` : who
}

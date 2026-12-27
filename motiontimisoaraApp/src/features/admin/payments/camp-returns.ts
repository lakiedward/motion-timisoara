import type { AdminPayment } from '@/api/payments/admin-payments'
import type { CampCancellation, CancellationEvent } from '@/api/payments/camp-cancellations'
import { fold } from '@/features/admin/courses/course-overview'

export type ReturnState = 'owed' | 'decide' | 'settled'

export const RETURN_LABEL: Record<ReturnState, string> = {
  owed: 'De restituit',
  decide: 'De decis suma',
  settled: 'Rezolvat',
}

export function returnState(cancellation: CampCancellation): ReturnState {
  if (cancellation.owed > 0) return 'owed'
  if (cancellation.undecided > 0) return 'decide'
  return 'settled'
}

export function openReturns(cancellations: CampCancellation[]) {
  return cancellations.filter((item) => returnState(item) !== 'settled')
}

export function withUndecided(payments: AdminPayment[], cancellations: CampCancellation[]) {
  const undecided = new Map(cancellations.map((item) => [item.paymentId, item.undecided]))
  return payments.map((payment) =>
    payment.source === 'PAYMENT' && undecided.has(payment.id)
      ? { ...payment, undecided_amount: undecided.get(payment.id) }
      : payment,
  )
}

export function searchReturns(cancellations: CampCancellation[], query: string) {
  const needle = fold(query.trim())
  if (!needle) return cancellations
  return cancellations.filter((item) =>
    fold([item.participantName, item.campTitle].filter(Boolean).join(' ')).includes(needle),
  )
}

export function withdrawnLabel(cancellation: CampCancellation) {
  if (cancellation.cancelledBy === 'PARTICIPANT') return 'S-a retras participantul'
  if (cancellation.cancelledBy === 'ORGANIZER') return 'A anulat organizatorul'
  return 'Nu s-a notat cine s-a retras'
}

const ROLE_LABEL = {
  PARTICIPANT: 'participant',
  ORGANIZER: 'organizator',
  ADMIN: 'administrator',
  STRIPE: 'din Stripe',
} as const

export function eventAuthor(entry: CancellationEvent) {
  const role = entry.role ? ROLE_LABEL[entry.role] : null
  if (entry.name && role) return `${entry.name} (${role})`
  return entry.name ?? role ?? 'autor necunoscut'
}

import type { AdminAuditEntry } from '@/api/audit/admin-audit'
import { formatMoney } from '@/lib/money'

export const ENTITY_LABELS: Record<string, string> = {
  profiles: 'Utilizator',
  coach_profiles: 'Fișă antrenor',
  clubs: 'Club',
  coach_invitation_codes: 'Cod antrenor',
  club_invitation_codes: 'Cod de club',
  courses: 'Curs',
  activities: 'Activitate',
  camps: 'Tabără',
  competitions: 'Concurs',
  locations: 'Locație',
  sports: 'Sport',
  feedback_answers: 'Părere',
  payments: 'Plată',
  enrollments: 'Înscriere',
  subscription_invoices: 'Factură abonament',
}

const NAMED_ACTIONS: Record<string, string> = {
  'club.approve': 'Club aprobat',
  'club.reject': 'Club respins',
  'club.unapprove': 'Aprobare retrasă',
  'club.resubmit': 'Club retrimis la verificare',
  'club_invitation.revoke': 'Cod de club retras',
  'user.enable': 'Cont activat',
  'user.disable': 'Cont dezactivat',
  'feedback_answer.hide': 'Părere ascunsă',
  'feedback_answer.unhide': 'Părere afișată din nou',
  'feedback_answer.delete': 'Părere ștearsă',
  'enrollment.cancel': 'Înscriere anulată',
  'enrollment.retain': 'Sumă reținută la anulare',
  'payment.deposit': 'Avans confirmat',
  'payment.balance': 'Sold confirmat',
  'payment.refund': 'Rambursare',
  'payment.refund_fail': 'Rambursare eșuată în Stripe',
}

const FEMININE = new Set([
  'coach_profiles',
  'activities',
  'camps',
  'locations',
  'feedback_answers',
  'payments',
  'enrollments',
  'subscription_invoices',
])

const OPERATIONS: Record<string, { masculine: string; feminine: string }> = {
  insert: { masculine: 'adăugat', feminine: 'adăugată' },
  update: { masculine: 'modificat', feminine: 'modificată' },
  delete: { masculine: 'șters', feminine: 'ștearsă' },
}

const EDIT_PATHS: Record<string, string> = {
  profiles: '/admin/users/:id/edit',
  clubs: '/admin/clubs/:id/edit',
  courses: '/admin/courses/:id/edit',
  activities: '/admin/activities/:id/edit',
  camps: '/admin/camps/:id/edit',
  competitions: '/admin/competitions/:id/edit',
  locations: '/admin/locations/:id/edit',
}

export const ENTITY_FILTER_OPTIONS = [
  { value: 'all', label: 'Toate' },
  ...Object.entries(ENTITY_LABELS).map(([value, label]) => ({ value, label })),
]

export function entityLabel(entityType: string) {
  return ENTITY_LABELS[entityType] ?? entityType
}

const REFUND_LABELS = {
  total: 'Rambursare totală',
  partial: 'Rambursare parțială',
  failed: 'Rambursare eșuată în Stripe',
} as const

export function actionLabel(entry: Pick<AdminAuditEntry, 'action' | 'entityType' | 'refund'>) {
  if (entry.refund) return REFUND_LABELS[entry.refund.kind]
  const named = NAMED_ACTIONS[entry.action]
  if (named) return named
  const operation = OPERATIONS[entry.action.split('.').pop() ?? '']
  if (!operation) return entry.action
  const form = FEMININE.has(entry.entityType) ? operation.feminine : operation.masculine
  return `${entityLabel(entry.entityType)} ${form}`
}

export function paymentLine(entry: Pick<AdminAuditEntry, 'refund' | 'installment'>) {
  const payment = entry.installment ?? entry.refund
  if (!payment) return null
  const method = payment.method === 'CASH' ? 'cash' : 'card'
  return `Sumă: ${formatMoney(payment.amount, payment.currency)} · ${method}`
}

export function cancellationLine(entry: Pick<AdminAuditEntry, 'cancellation' | 'retained'>) {
  if (entry.retained) {
    return `Reținut: ${formatMoney(entry.retained.amount, entry.retained.currency)}`
  }
  const cancellation = entry.cancellation
  if (!cancellation) return null
  const { withdrawnBy, owed, undecided, currency } = cancellation
  const who = withdrawnBy === 'PARTICIPANT' ? 'S-a retras participantul' : 'A anulat organizatorul'
  return [
    who,
    owed > 0 ? `de restituit ${formatMoney(owed, currency)}` : null,
    undecided > 0 ? `de decis ${formatMoney(undecided, currency)}` : null,
  ]
    .filter(Boolean)
    .join(' · ')
}

export function actorLabel(entry: Pick<AdminAuditEntry, 'actorName' | 'source'>) {
  if (entry.actorName) return entry.actorName
  return entry.source === 'owner' ? 'Cont șters' : 'Administrator șters'
}

export function entityLink(entry: Pick<AdminAuditEntry, 'action' | 'entityType' | 'entityId'>) {
  if (entry.action.endsWith('.delete')) return null
  const path = EDIT_PATHS[entry.entityType]
  return path ? path.replace(':id', entry.entityId) : null
}

const TIME = new Intl.DateTimeFormat('ro-RO', {
  timeZone: 'Europe/Bucharest',
  day: 'numeric',
  month: 'short',
  year: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
})

export function formatAuditTime(iso: string) {
  return TIME.format(new Date(iso))
}

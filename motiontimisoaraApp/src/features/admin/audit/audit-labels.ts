import type { AdminAuditEntry } from '@/api/audit/admin-audit'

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
}

const NAMED_ACTIONS: Record<string, string> = {
  'club.approve': 'Club aprobat',
  'club_invitation.revoke': 'Cod de club anulat',
  'user.enable': 'Cont activat',
  'user.disable': 'Cont dezactivat',
}

const OPERATIONS: Record<string, string> = {
  insert: 'adăugat',
  update: 'modificat',
  delete: 'șters',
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

export function actionLabel(entry: Pick<AdminAuditEntry, 'action' | 'entityType'>) {
  const named = NAMED_ACTIONS[entry.action]
  if (named) return named
  const operation = OPERATIONS[entry.action.split('.').pop() ?? '']
  return operation ? `${entityLabel(entry.entityType)} ${operation}` : entry.action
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

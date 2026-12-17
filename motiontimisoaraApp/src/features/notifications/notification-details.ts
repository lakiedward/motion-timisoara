import type { Role } from '@/api/auth'
import type { NotificationItem } from '@/api/notifications/inbox'

const destinations: Partial<Record<Role, Record<string, [string, string]>>> = {
  COACH: {
    enrollment: ['Înscriere nouă', '/coach'],
    withdrawal: ['Retragere de la o ofertă', '/coach'],
    review: ['Părere nouă', '/coach/pareri'],
  },
  CLUB: {
    enrollment: ['Înscriere nouă', '/club'],
    withdrawal: ['Retragere de la o ofertă', '/club'],
    coach_change: ['Schimbare în echipa de antrenori', '/club/coaches'],
  },
  PARENT: {
    enrollment: ['Înscriere confirmată', '/account/enrollments'],
    cancellation: ['Înscriere anulată', '/account/enrollments'],
    schedule: ['Program modificat', '/account/enrollments'],
    low_sessions: ['Mai ai puține ședințe', '/account/enrollments'],
    payment: ['Plată confirmată', '/account/enrollments'],
    refund: ['Rambursare înregistrată', '/account/enrollments'],
    feedback: ['Spune-ne părerea ta', '/account'],
    announcement: ['Anunț nou', '/account/announcements'],
    attendance: ['Prezență actualizată', '/account/attendance'],
    course: ['Noutăți despre cursuri', '/cursuri'],
    camp: ['Noutăți despre tabere', '/tabere'],
  },
  ADMIN: {
    club_approval: ['Club în așteptarea aprobării', '/admin/clubs'],
  },
}

export function notificationDetails(role: Role, item: NotificationItem) {
  const entry = destinations[role]?.[item.kind]
  if (!Array.isArray(entry) || entry[1] !== item.path) {
    return { title: 'Notificare Motion', path: null }
  }
  return { title: entry[0], path: entry[1] }
}

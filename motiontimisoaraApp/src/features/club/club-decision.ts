import type { Club } from '@/api/club'

export type ClubDecision = { kind: 'REJECTED' | 'WITHDRAWN'; reason: string; date: string | null }

const DATE = new Intl.DateTimeFormat('ro-RO', {
  day: '2-digit',
  month: '2-digit',
  year: 'numeric',
  timeZone: 'Europe/Bucharest',
})

/** dd.mm.yyyy in Romanian time, or null for a missing or invalid timestamp. */
export function decisionDate(at: string | null | undefined): string | null {
  if (!at) return null
  const d = new Date(at)
  return Number.isNaN(d.getTime()) ? null : DATE.format(d)
}

/** The admin's decision on a club without approval, read from my_club() (00176). */
export function clubDecision(
  club: Pick<Club, 'approved_at' | 'rejected_at' | 'rejection_kind' | 'rejection_reason'>,
): ClubDecision | null {
  if (club.approved_at || !club.rejection_reason) return null
  if (club.rejection_kind === 'REJECTED' || club.rejection_kind === 'WITHDRAWN') {
    return {
      kind: club.rejection_kind,
      reason: club.rejection_reason,
      date: decisionDate(club.rejected_at),
    }
  }
  return null
}

const on = (date: string | null) => (date ? ` pe ${date}` : '')

export const CLUB_DECISION_COPY = {
  REJECTED: {
    title: 'Clubul tău a fost respins',
    lead: (clubName: string, date: string | null) =>
      `Un administrator Motion a respins clubul ${clubName}${on(date)}.`,
  },
  WITHDRAWN: {
    title: 'Aprobarea clubului a fost retrasă',
    lead: (clubName: string, date: string | null) =>
      `Un administrator Motion a retras aprobarea clubului ${clubName}${on(date)}. Clubul nu mai apare pe site și nu primește înscrieri noi; înscrierile existente rămân.`,
  },
  next: 'Corectează datele din profilul clubului, apoi scrie-ne ca să verificăm din nou.',
  reasonLabel: 'Motiv',
  fixAction: 'Corectează profilul clubului',
  contactAction: 'Scrie-ne',
} as const

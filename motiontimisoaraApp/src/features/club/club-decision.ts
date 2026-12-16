import type { Club } from '@/api/club'

export type OwnClubDecision = {
  kind: 'REJECTED' | 'WITHDRAWN'
  reason: string
  date: string | null
}

const DATE = new Intl.DateTimeFormat('ro-RO', {
  day: '2-digit',
  month: '2-digit',
  year: 'numeric',
  timeZone: 'Europe/Bucharest',
})

export function decisionDate(at: string | null | undefined): string | null {
  if (!at) return null
  const d = new Date(at)
  return Number.isNaN(d.getTime()) ? null : DATE.format(d)
}

export function ownClubDecision(
  club: Pick<Club, 'approved_at' | 'rejected_at' | 'rejection_kind' | 'rejection_reason'>,
): OwnClubDecision | null {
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
  next: 'Corectează datele din profilul clubului, apoi retrimite clubul la verificare.',
  reasonLabel: 'Motiv',
  fixAction: 'Corectează profilul clubului',
  resubmitAction: 'Retrimite la verificare',
  resubmitting: 'Se retrimite…',
  resubmitted: 'Clubul a fost retrimis la verificare.',
} as const

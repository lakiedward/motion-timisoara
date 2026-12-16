import type { AdminClub } from '@/api/admin'

export type ClubDecision = 'reject' | 'withdraw'

export const REASON_MIN = 10
export const REASON_MAX = 500

export const DECISION_COPY: Record<
  ClubDecision,
  { title: string; text: string; confirm: string; pending: string; done: string }
> = {
  reject: {
    title: 'Respingi clubul',
    text: 'Clubul rămâne ascuns de pe site. Proprietarul va vedea motivul în contul lui. Îl poți aproba mai târziu.',
    confirm: 'Respinge clubul',
    pending: 'Se respinge…',
    done: 'a fost respins',
  },
  withdraw: {
    title: 'Retragi aprobarea clubului',
    text: 'Clubul și ofertele lui dispar de pe site. Nu mai primește înscrieri, reînnoiri sau plăți noi; cele existente rămân. Proprietarul va vedea motivul în contul lui.',
    confirm: 'Retrage aprobarea',
    pending: 'Se retrage…',
    done: 'nu mai e aprobat',
  },
}

export function reasonLength(reason: string) {
  return reason.trim().replace(/\s+/g, ' ').length
}

export function rejectionLabel(club: Pick<AdminClub, 'rejection_kind'>) {
  return club.rejection_kind === 'WITHDRAWN' ? 'Aprobare retrasă' : 'Respins'
}

const DATE = new Intl.DateTimeFormat('ro-RO', {
  timeZone: 'Europe/Bucharest',
  day: 'numeric',
  month: 'short',
  year: 'numeric',
})

export function rejectionMeta(club: Pick<AdminClub, 'rejected_at' | 'rejected_by_name'>) {
  if (!club.rejected_at) return ''
  const when = DATE.format(new Date(club.rejected_at))
  return club.rejected_by_name ? `${when}, de ${club.rejected_by_name}` : when
}

export type PreviousRejection = {
  badge: string
  resubmittedOn: string
  decision: string
  reason: string | null
}

export function previousRejection(club: AdminClub): PreviousRejection | null {
  if (club.approved_at || club.rejected_at || !club.resubmitted_at) return null
  const count = club.resubmit_count ?? 1
  const label =
    club.previous_rejection_kind === 'WITHDRAWN' ? 'Aprobare retrasă anterior' : 'Respins anterior'
  const meta = club.previous_rejected_at
    ? rejectionMeta({
        rejected_at: club.previous_rejected_at,
        rejected_by_name: club.previous_rejected_by_name ?? null,
      })
    : ''
  return {
    badge: count > 1 ? `Retrimis de ${count} ori` : 'Retrimis la verificare',
    resubmittedOn: DATE.format(new Date(club.resubmitted_at)),
    decision: meta ? `${label}: ${meta}` : label,
    reason: club.previous_rejection_reason ?? null,
  }
}

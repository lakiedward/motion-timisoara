import type { AdminClubInvitation } from '@/api/invite-codes/admin-club-invitations'

const SHORT_DATE = new Intl.DateTimeFormat('ro-RO', {
  timeZone: 'Europe/Bucharest',
  day: 'numeric',
  month: 'short',
  year: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
})

export function invitationTimeLabel(invitation: AdminClubInvitation, now = Date.now()) {
  if (invitation.status === 'revoked' && invitation.revokedAt) {
    return `Anulat ${SHORT_DATE.format(new Date(invitation.revokedAt))}`
  }
  if (!invitation.expiresAt) return 'Fără expirare'
  const moment = new Date(invitation.expiresAt)
  return `${moment.getTime() <= now ? 'A expirat' : 'Expiră'} ${SHORT_DATE.format(moment)}`
}

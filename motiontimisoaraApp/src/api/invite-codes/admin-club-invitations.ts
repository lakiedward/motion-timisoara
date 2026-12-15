import { supabase } from '@/lib/supabase'

export const ADMIN_CLUB_INVITATIONS_QUERY_KEY = ['admin-club-invitations'] as const

export type ClubInvitationState = 'active' | 'used' | 'expired' | 'revoked'

export type AdminClubInvitation = {
  id: string
  code: string
  clubId: string
  clubName: string
  createdByName: string | null
  createdAt: string
  maxUses: number
  currentUses: number
  expiresAt: string | null
  status: ClubInvitationState
  revokedAt: string | null
}

const STATES: readonly ClubInvitationState[] = ['active', 'used', 'expired', 'revoked']

export async function getAdminClubInvitations(includeInactive: boolean): Promise<AdminClubInvitation[]> {
  const { data, error } = await supabase.rpc('admin_club_invitations', {
    p_include_inactive: includeInactive,
  })
  if (error) throw new Error('Nu am putut încărca codurile cluburilor.', { cause: error })
  return (data ?? []).map((row) => ({
    id: row.id,
    code: row.code,
    clubId: row.club_id,
    clubName: row.club_name,
    createdByName: row.created_by_name ?? null,
    createdAt: row.created_at,
    maxUses: row.max_uses,
    currentUses: row.current_uses,
    expiresAt: row.expires_at ?? null,
    status: STATES.includes(row.status as ClubInvitationState)
      ? (row.status as ClubInvitationState)
      : 'expired',
    revokedAt: row.revoked_at ?? null,
  }))
}

export async function revokeClubInvitation(id: string): Promise<boolean> {
  const { data, error } = await supabase.rpc('admin_revoke_club_invitation', { p_id: id })
  if (error) throw new Error('Nu am putut anula codul.', { cause: error })
  return data === true
}

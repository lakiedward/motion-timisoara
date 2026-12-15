import { beforeEach, expect, test, vi } from 'vitest'

import { getAdminClubInvitations, revokeClubInvitation } from './admin-club-invitations'

const rpc = vi.fn()
vi.mock('@/lib/supabase', () => ({ supabase: { rpc: (...args: unknown[]) => rpc(...args) } }))

beforeEach(() => rpc.mockReset())

test('maps the admin list and passes the scope', async () => {
  rpc.mockResolvedValue({
    data: [
      {
        id: 'code-1',
        code: 'ABCD-EFGH',
        club_id: 'club-1',
        club_name: 'Club Test',
        created_by_name: null,
        created_at: '2026-12-15T10:00:00Z',
        max_uses: 1,
        current_uses: 0,
        expires_at: null,
        status: 'revoked',
        revoked_at: '2026-12-15T12:00:00Z',
      },
      { id: 'code-2', status: 'odd', club_name: 'X', code: 'C', club_id: 'c', created_at: 'd', max_uses: 1, current_uses: 0 },
    ],
    error: null,
  })
  const rows = await getAdminClubInvitations(true)
  expect(rpc).toHaveBeenCalledWith('admin_club_invitations', { p_include_inactive: true })
  expect(rows[0]).toEqual({
    id: 'code-1',
    code: 'ABCD-EFGH',
    clubId: 'club-1',
    clubName: 'Club Test',
    createdByName: null,
    createdAt: '2026-12-15T10:00:00Z',
    maxUses: 1,
    currentUses: 0,
    expiresAt: null,
    status: 'revoked',
    revokedAt: '2026-12-15T12:00:00Z',
  })
  expect(rows[1].status).toBe('expired')
})

test('revocation reports whether the code changed', async () => {
  rpc.mockResolvedValueOnce({ data: true, error: null }).mockResolvedValueOnce({ data: false, error: null })
  expect(await revokeClubInvitation('code-1')).toBe(true)
  expect(rpc).toHaveBeenCalledWith('admin_revoke_club_invitation', { p_id: 'code-1' })
  expect(await revokeClubInvitation('code-1')).toBe(false)
})

test('server refusals become Romanian errors', async () => {
  rpc.mockResolvedValue({ data: null, error: { code: '42501', message: 'denied' } })
  await expect(getAdminClubInvitations(false)).rejects.toThrow('Nu am putut încărca codurile cluburilor.')
  await expect(revokeClubInvitation('code-1')).rejects.toThrow('Nu am putut anula codul.')
})

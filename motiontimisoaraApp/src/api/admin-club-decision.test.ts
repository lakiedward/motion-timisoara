import { beforeEach, expect, test, vi } from 'vitest'

import { rejectClub, withdrawClubApproval } from './admin'

const rpc = vi.fn()
vi.mock('@/lib/supabase', () => ({ supabase: { rpc: (...args: unknown[]) => rpc(...args) } }))

beforeEach(() => rpc.mockReset())

test('rejectClub trimite motivul fără spații la capete către reject_club', async () => {
  rpc.mockResolvedValue({ data: null, error: null })
  await rejectClub('club-1', '  Datele firmei nu se potrivesc  ')
  expect(rpc).toHaveBeenCalledWith('reject_club', {
    p_club_id: 'club-1',
    p_reason: 'Datele firmei nu se potrivesc',
  })
})

test('withdrawClubApproval cheamă unapprove_club', async () => {
  rpc.mockResolvedValue({ data: null, error: null })
  await withdrawClubApproval('club-2', 'Firma a fost radiată')
  expect(rpc).toHaveBeenCalledWith('unapprove_club', {
    p_club_id: 'club-2',
    p_reason: 'Firma a fost radiată',
  })
})

test('erorile cunoscute primesc mesaje în română', async () => {
  rpc.mockResolvedValue({ data: null, error: { code: '22023', hint: 'club_rejection_reason' } })
  await expect(rejectClub('club-1', 'scurt')).rejects.toThrow(
    'Scrie un motiv între 10 și 500 de caractere.',
  )
  rpc.mockResolvedValue({ data: null, error: { code: 'P0001', hint: 'club_already_approved' } })
  await expect(rejectClub('club-1', 'motiv suficient de lung')).rejects.toThrow(
    'Clubul a fost aprobat între timp. Reîncarcă lista.',
  )
  rpc.mockResolvedValue({ data: null, error: { code: 'P0001', hint: 'club_not_approved' } })
  await expect(withdrawClubApproval('club-1', 'motiv suficient de lung')).rejects.toThrow(
    'Clubul nu mai e aprobat. Reîncarcă lista.',
  )
})

test('erorile necunoscute au un mesaj general', async () => {
  rpc.mockResolvedValue({ data: null, error: { code: '42501' } })
  await expect(rejectClub('club-1', 'motiv suficient de lung')).rejects.toThrow(
    'Nu am putut respinge clubul.',
  )
  await expect(withdrawClubApproval('club-1', 'motiv suficient de lung')).rejects.toThrow(
    'Nu am putut retrage aprobarea.',
  )
})

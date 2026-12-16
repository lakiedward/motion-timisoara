import { beforeEach, expect, test, vi } from 'vitest'

import { resubmitClub } from './club'

const rpc = vi.fn()
vi.mock('@/lib/supabase', () => ({ supabase: { rpc: (...args: unknown[]) => rpc(...args) } }))

beforeEach(() => rpc.mockReset())

test('resubmitClub cheamă resubmit_club cu id-ul clubului', async () => {
  rpc.mockResolvedValue({ data: null, error: null })
  await resubmitClub('club-1')
  expect(rpc).toHaveBeenCalledWith('resubmit_club', { p_club_id: 'club-1' })
})

test('erorile cunoscute primesc mesaje în română, restul unul general', async () => {
  rpc.mockResolvedValue({ data: null, error: { code: 'P0001', hint: 'club_not_rejected' } })
  await expect(resubmitClub('club-1')).rejects.toThrow('Clubul a fost deja retrimis la verificare.')
  rpc.mockResolvedValue({ data: null, error: { code: '42501', hint: 'club_forbidden' } })
  await expect(resubmitClub('club-1')).rejects.toThrow(
    'Doar proprietarul clubului poate cere o nouă verificare.',
  )
  rpc.mockResolvedValue({ data: null, error: { code: '08006', hint: null } })
  await expect(resubmitClub('club-1')).rejects.toThrow(
    'Nu am putut retrimite clubul. Încearcă din nou.',
  )
})

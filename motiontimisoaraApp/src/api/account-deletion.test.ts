import { afterEach, beforeEach, expect, test, vi } from 'vitest'

import {
  ACCOUNT_DELETION_ERROR,
  ACCOUNT_DELETION_PARENT_ONLY,
  ACCOUNT_DELETION_UNCONFIRMED,
  AccountDeletionError,
  deleteMyAccount,
  signOutDeletedAccount,
} from './account-deletion'
import { OFFLINE_ERROR } from '@/lib/connection'
import { supabase } from '@/lib/supabase'
import { clearPushBeforeSignOut } from './notifications'

const storage = vi.hoisted(() => ({ list: vi.fn(), remove: vi.fn() }))

vi.mock('@/lib/supabase', () => ({
  supabase: {
    rpc: vi.fn(),
    auth: { signOut: vi.fn() },
    storage: { from: vi.fn(() => storage) },
  },
}))
vi.mock('./notifications', () => ({ clearPushBeforeSignOut: vi.fn() }))

const rpc = vi.mocked(supabase.rpc)
const signOut = vi.mocked(supabase.auth.signOut)

beforeEach(() => {
  rpc.mockReset()
  signOut.mockReset()
  storage.list.mockReset()
  storage.remove.mockReset()
  storage.list.mockResolvedValue({ data: [], error: null })
  vi.mocked(clearPushBeforeSignOut).mockResolvedValue(undefined)
})

afterEach(() => void vi.restoreAllMocks())

test('fără internet nu pleacă nicio cerere, nici după reconectare', async () => {
  vi.mocked(clearPushBeforeSignOut).mockClear()
  const connection = vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false)
  const attempt = deleteMyAccount('u1')
  await expect(attempt).rejects.toBeInstanceOf(AccountDeletionError)
  await expect(attempt).rejects.toThrow(OFFLINE_ERROR)
  connection.mockReturnValue(true)
  window.dispatchEvent(new Event('online'))
  await Promise.resolve()
  expect(clearPushBeforeSignOut).not.toHaveBeenCalled()
  expect(rpc).not.toHaveBeenCalled()
  expect(storage.list).not.toHaveBeenCalled()
})

test('șterge contul și pozele copiilor fără să deconecteze încă', async () => {
  rpc.mockResolvedValue({ data: { mode: 'anonymized' }, error: null } as never)
  storage.list.mockResolvedValue({
    data: [
      { id: 'f1', name: 'ana.jpg' },
      { id: null, name: 'dosar' },
    ],
    error: null,
  })
  await expect(deleteMyAccount('u1')).resolves.toBe('anonymized')
  expect(rpc).toHaveBeenCalledWith('delete_my_account')
  expect(storage.list).toHaveBeenCalledWith('u1', { limit: 1000 })
  expect(storage.remove).toHaveBeenCalledWith(['u1/ana.jpg'])
  expect(signOut).not.toHaveBeenCalled()
  expect(clearPushBeforeSignOut).toHaveBeenCalled()
  await signOutDeletedAccount()
  expect(signOut).toHaveBeenCalledWith({ scope: 'local' })
})

test('un cont fără plăți se șterge complet', async () => {
  rpc.mockResolvedValue({ data: { mode: 'deleted' }, error: null } as never)
  await expect(deleteMyAccount('u1')).resolves.toBe('deleted')
  expect(storage.remove).not.toHaveBeenCalled()
})

test('un cont de club sau antrenor primește mesajul despre cerere', async () => {
  rpc.mockResolvedValue({
    data: null,
    error: { message: 'x', hint: 'account_deletion_parent_only' },
  } as never)
  await expect(deleteMyAccount('u1')).rejects.toThrow(ACCOUNT_DELETION_PARENT_ONLY)
  expect(signOut).not.toHaveBeenCalled()
})

test.each([
  ['fără răspuns', { message: 'TypeError: Failed to fetch', code: '' }],
  ['cu 502 fără cod', { message: '<html>502 Bad Gateway</html>' }],
  ['cu sesiunea expirată', { message: 'JWT expired', code: 'PGRST303' }],
  ['fără sesiune', { message: 'Autentificarea este necesară', code: '42501' }],
])('ștergerea %s rămâne neconfirmată', async (_, error) => {
  rpc.mockResolvedValue({ data: null, error } as never)
  await expect(deleteMyAccount('u1')).rejects.toThrow(ACCOUNT_DELETION_UNCONFIRMED)
  expect(storage.list).not.toHaveBeenCalled()
  expect(signOut).not.toHaveBeenCalled()
})

test('un refuz clar al serverului păstrează mesajul general', async () => {
  rpc.mockResolvedValue({ data: null, error: { message: 'timeout', code: '57014' } } as never)
  await expect(deleteMyAccount('u1')).rejects.toThrow(ACCOUNT_DELETION_ERROR)
  expect(signOut).not.toHaveBeenCalled()
})

test.each([
  ['deleted', { code: 'P0002', hint: 'account_already_deleted', message: 'x' }],
  ['anonymized', { code: 'account_deleted', message: 'Contul a fost șters.' }],
])('un cont deja șters (%s) este o reușită și curăță pozele', async (mode, error) => {
  rpc.mockResolvedValue({ data: null, error } as never)
  storage.list.mockResolvedValue({ data: [{ id: 'f1', name: 'ana.jpg' }], error: null })
  await expect(deleteMyAccount('u1')).resolves.toBe(mode)
  expect(storage.remove).toHaveBeenCalledWith(['u1/ana.jpg'])
})

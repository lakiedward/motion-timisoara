import { isOffline, OFFLINE_ERROR } from '@/lib/connection'
import { supabase } from '@/lib/supabase'
import { clearPushBeforeSignOut } from './notifications'

export type AccountDeletionMode = 'deleted' | 'anonymized'

export const ACCOUNT_DELETION_ERROR =
  'Nu am putut șterge contul. Verifică conexiunea și încearcă din nou.'
export const ACCOUNT_DELETION_UNCONFIRMED =
  'Nu am putut verifica dacă contul a fost șters. Apasă din nou „Șterge contul”: dacă nu s-a șters, îl ștergem acum, iar dacă s-a șters deja, îți spunem.'
export const ACCOUNT_DELETION_PARENT_ONLY =
  'Contul de club sau de antrenor se șterge la cerere. Scrie-ne din pagina de contact.'

export class AccountDeletionError extends Error {}

const SESSION_REFUSALS = new Set(['42501', 'PGRST301', 'PGRST303'])

async function removeChildPhotos(userId: string) {
  const bucket = supabase.storage.from('child-photos')
  const { data } = await bucket.list(userId, { limit: 1000 })
  const paths = (data ?? []).filter((f) => f.id !== null).map((f) => `${userId}/${f.name}`)
  if (paths.length) await bucket.remove(paths)
}

export async function deleteMyAccount(userId: string): Promise<AccountDeletionMode> {
  if (isOffline()) throw new AccountDeletionError(OFFLINE_ERROR)
  await clearPushBeforeSignOut().catch(() => undefined)
  const { data, error } = await supabase.rpc('delete_my_account')
  const gone = error?.code === 'P0002' && error.hint === 'account_already_deleted'
  const emptied = error?.code === 'account_deleted'
  if (error && !gone && !emptied) {
    if (error.hint === 'account_deletion_parent_only')
      throw new AccountDeletionError(ACCOUNT_DELETION_PARENT_ONLY)
    throw new AccountDeletionError(
      !error.code || SESSION_REFUSALS.has(error.code)
        ? ACCOUNT_DELETION_UNCONFIRMED
        : ACCOUNT_DELETION_ERROR,
    )
  }
  await removeChildPhotos(userId).catch(() => undefined)
  if (error) return emptied ? 'anonymized' : 'deleted'
  const mode = (data as { mode?: string } | null)?.mode
  return mode === 'anonymized' ? 'anonymized' : 'deleted'
}

export async function signOutDeletedAccount() {
  await supabase.auth.signOut({ scope: 'local' })
}

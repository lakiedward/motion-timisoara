import { isOffline, OFFLINE_ERROR } from '@/lib/connection'
import { supabase } from '@/lib/supabase'

export interface ChildDeletionPreview {
  hasHistory: boolean
  cardPaymentPending: boolean
  activeEnrollments: { title: string; paid: boolean }[]
  version: string
}

export type ChildDeletionMode = 'deleted' | 'anonymized'

export const CHILD_DELETION_ERROR = 'Nu am putut șterge copilul.'

export class ChildDeletionChangedError extends Error {}

export class ChildPaymentBusyError extends Error {
  constructor() {
    super(
      'Datele copilului se actualizează chiar acum. Nu am șters nimic. Încearcă din nou în câteva secunde.',
    )
  }
}

function isPreview(value: unknown): value is {
  has_history: boolean
  card_payment_pending: boolean
  active_enrollments: { title: string; paid: boolean }[]
  version: string
} {
  const row = value as Record<string, unknown> | null
  return (
    typeof row?.has_history === 'boolean' &&
    typeof row.card_payment_pending === 'boolean' &&
    typeof row.version === 'string' &&
    Array.isArray(row.active_enrollments)
  )
}

export async function getChildDeletionPreview(childId: string): Promise<ChildDeletionPreview> {
  if (isOffline()) throw new Error(OFFLINE_ERROR)
  const { data, error } = await supabase.rpc('get_child_deletion_preview', { p_child_id: childId })
  if (error) throw error
  if (!isPreview(data)) throw new Error('invalid_child_deletion_preview')
  return {
    hasHistory: data.has_history,
    cardPaymentPending: data.card_payment_pending,
    activeEnrollments: data.active_enrollments,
    version: data.version,
  }
}

type DeletedChild = { id: string; photo_storage_path?: string | null }

export const isMissingChild = (error: unknown) => {
  const { code, hint, message } = (error ?? {}) as Partial<
    Record<'code' | 'hint' | 'message', string>
  >
  return code === '42501' && !hint && !message?.startsWith('permission denied')
}

export async function removeChildPhoto({ photo_storage_path: path }: DeletedChild) {
  if (path)
    await supabase.storage
      .from('child-photos')
      .remove([path])
      .catch(() => undefined)
}

export async function deleteChildProfile(
  child: DeletedChild,
  { hasHistory, version }: Pick<ChildDeletionPreview, 'hasHistory' | 'version'>,
): Promise<ChildDeletionMode> {
  if (isOffline()) throw new Error(OFFLINE_ERROR)
  const { data, error } = await supabase.rpc('delete_child_profile', {
    p_child_id: child.id,
    p_expect_history: hasHistory,
    p_version: version,
  })
  if (error?.hint === 'child_history_changed') throw new ChildDeletionChangedError(error.message)
  if (error?.hint === 'child_payment_busy') throw new ChildPaymentBusyError()
  if (error) throw error
  const mode = (data as { mode?: string } | null)?.mode
  if (mode !== 'deleted' && mode !== 'anonymized') throw new Error('invalid_child_deletion_result')
  await removeChildPhoto(child)
  return mode
}

import { supabase } from '@/lib/supabase'
import type { MotiScreen } from '../../../supabase/functions/_shared/moti/catalog'

export type MotiStatus = 'match' | 'clarify' | 'none' | 'sensitive' | 'unavailable'

export interface MotiReply {
  status: MotiStatus
  guideId?: string
}

const STATUSES: readonly MotiStatus[] = ['match', 'clarify', 'none', 'sensitive', 'unavailable']

export function motiAiEnabled(): boolean {
  return import.meta.env.VITE_MOTI_AI === '1'
}

function parseReply(data: unknown): MotiReply {
  if (!data || typeof data !== 'object') return { status: 'unavailable' }
  const { status, guideId } = data as { status?: unknown; guideId?: unknown }
  if (typeof status !== 'string' || !STATUSES.includes(status as MotiStatus)) {
    return { status: 'unavailable' }
  }
  if (status === 'match') {
    return typeof guideId === 'string' && guideId ? { status, guideId } : { status: 'unavailable' }
  }
  return { status: status as MotiStatus }
}

export async function askMoti(
  question: string,
  screen: MotiScreen,
  as?: 'club',
): Promise<MotiReply> {
  if (!motiAiEnabled()) return { status: 'unavailable' }
  try {
    const { data, error } = await supabase.functions.invoke('moti-guide', {
      body: as ? { question, screen, as } : { question, screen },
    })
    if (error) return { status: 'unavailable' }
    return parseReply(data)
  } catch {
    return { status: 'unavailable' }
  }
}

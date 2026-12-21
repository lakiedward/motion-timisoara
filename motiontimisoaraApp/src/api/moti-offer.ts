import { supabase } from '@/lib/supabase'

export const OFFER_KINDS = ['course', 'activity', 'camp'] as const
export type OfferKind = (typeof OFFER_KINDS)[number]

export interface OfferDraft {
  kind: OfferKind
  name?: string
  description?: string
  location?: string
  weekday?: number
}

export type OfferReply =
  | { status: 'proposal'; draft: OfferDraft; note?: string }
  | { status: 'form' | 'clarify' | 'stopped'; draft?: OfferDraft; reply?: string }
  | { status: 'cancelled' }
  | { status: 'unavailable'; reason: 'off' | 'limit' | 'failed' }

export const OFFER_MESSAGE_MAX = 2000
const TEXT_MAX = { name: 120, description: 2000, location: 120 } as const
const REPLY_MAX = 1000
const TIMEOUT_MS = 12_000
const FAILED: OfferReply = { status: 'unavailable', reason: 'failed' }

export function motiOfferEnabled(): boolean {
  return import.meta.env.VITE_MOTI_OFFER === '1'
}

function parseDraft(value: unknown): OfferDraft | null {
  if (!value || typeof value !== 'object') return null
  const raw = value as Record<string, unknown>
  const kind = OFFER_KINDS.find((item) => item === raw.kind)
  if (!kind) return null
  const draft: OfferDraft = { kind }
  for (const field of ['name', 'description', 'location'] as const) {
    const text = raw[field]
    if (text === undefined || text === null) continue
    if (typeof text !== 'string' || text.length > TEXT_MAX[field]) return null
    if (text.trim()) draft[field] = text.trim()
  }
  const day = raw.weekday
  if (day !== undefined && day !== null) {
    if (typeof day !== 'number' || !Number.isInteger(day) || day < 1 || day > 7) return null
    draft.weekday = day
  }
  return draft
}

export function parseOfferReply(data: unknown): OfferReply {
  if (!data || typeof data !== 'object') return FAILED
  const raw = data as Record<string, unknown>
  if (raw.status === 'cancelled') return { status: 'cancelled' }
  if (raw.status === 'unavailable') {
    return raw.reason === 'off' || raw.reason === 'limit'
      ? { status: 'unavailable', reason: raw.reason }
      : FAILED
  }
  const draft = raw.draft === undefined || raw.draft === null ? undefined : parseDraft(raw.draft)
  if (draft === null) return FAILED
  const text = (raw.status === 'proposal' ? raw.note : raw.reply) ?? ''
  if (typeof text !== 'string' || text.length > REPLY_MAX) return FAILED
  if (raw.status === 'proposal')
    return draft ? { status: 'proposal', draft, ...(text ? { note: text } : {}) } : FAILED
  const reply = text ? { reply: text } : {}
  if (raw.status === 'form' || raw.status === 'clarify' || raw.status === 'stopped')
    return { status: raw.status, ...(draft ? { draft } : {}), ...reply }
  return FAILED
}

export async function askMotiOffer(
  message: string,
  draft?: OfferDraft,
  as?: 'club',
): Promise<OfferReply> {
  if (!motiOfferEnabled()) return { status: 'unavailable', reason: 'off' }
  try {
    const { data, error } = await supabase.functions.invoke('moti-offer', {
      body: { message, ...(draft ? { draft } : {}), ...(as ? { as } : {}) },
      timeout: TIMEOUT_MS,
    })
    return error ? FAILED : parseOfferReply(data)
  } catch {
    return FAILED
  }
}

import { supabase } from '@/lib/supabase'

export const OFFER_KINDS = ['course', 'activity', 'camp'] as const
export type OfferKind = (typeof OFFER_KINDS)[number]

export const OFFER_PHASES = ['collecting', 'ready_draft', 'ready_camp'] as const
export type OfferPhase = (typeof OFFER_PHASES)[number]

export const OFFER_CONFIRM_ACTIONS = ['create', 'publish'] as const
export type OfferConfirmAction = (typeof OFFER_CONFIRM_ACTIONS)[number]

export interface OfferDraft {
  kind: OfferKind
  name?: string
  description?: string
  location?: string
  weekday?: number
}

export interface ChatOfferDraft {
  kind?: OfferKind
  name?: string
  description?: string
  sport?: string
  coach?: string
  location?: string
  capacity?: number
  price?: number
  adultPrice?: number
  ageFrom?: number
  ageTo?: number
  startDate?: string
  endDate?: string
  weekday?: number
  startTime?: string
  endTime?: string
  rules?: string
}

export type OfferReply =
  | { status: 'proposal'; draft: OfferDraft; note?: string }
  | { status: 'form' | 'clarify' | 'stopped'; draft?: OfferDraft; reply?: string }
  | { status: 'cancelled' }
  | { status: 'unavailable'; reason: 'off' | 'limit' | 'failed' }

export type ChatOfferReply =
  | { status: 'proposal'; draft: ChatOfferDraft; note?: string }
  | { status: 'confirm'; action: OfferConfirmAction }
  | { status: 'help'; draft?: ChatOfferDraft; reply?: string }
  | { status: 'form' | 'clarify' | 'stopped'; draft?: ChatOfferDraft; reply?: string }
  | { status: 'cancelled' }
  | { status: 'unavailable'; reason: 'off' | 'limit' | 'failed' }

export interface ChatOfferRequest {
  message: string
  phase: OfferPhase
  draft?: ChatOfferDraft
  hasPhoto?: boolean
  as?: 'club'
}

export const OFFER_MESSAGE_MAX = 2000
const TEXT_MAX = { name: 120, description: 2000, location: 120 } as const
const CHAT_TEXT_MAX = {
  name: 120,
  description: 2000,
  sport: 80,
  coach: 120,
  location: 120,
  rules: 8000,
} as const
const CAPACITY_MAX = 2_147_483_647
const AMOUNT_MAX_BANI = 9_007_199_254_740_991n
const AGE_MAX = 25
const REPLY_MAX = 1000
const TIMEOUT_MS = 12_000
const CLOCK_RE = /^([01]\d|2[0-3]):[0-5]\d$/
const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/
const SINGLE_CONTROL_RE = /\p{C}/u
const MULTI_CONTROL_RE = /[^\P{Cc}\n\r\t]/u
const FAILED: OfferReply = { status: 'unavailable', reason: 'failed' }
const CHAT_FAILED: ChatOfferReply = { status: 'unavailable', reason: 'failed' }

export function motiOfferEnabled(): boolean {
  return import.meta.env.VITE_MOTI_OFFER === '1'
}

function isValidAmount(value: unknown): value is number {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) return false
  const text = String(value === 0 ? 0 : value)
  if (!/^\d+(?:\.\d{1,2})?$/.test(text)) return false
  const [whole, fraction = ''] = text.split('.')
  const bani = BigInt(whole) * 100n + BigInt(fraction.padEnd(2, '0'))
  return bani >= 0n && bani <= AMOUNT_MAX_BANI
}

function isValidIsoDate(value: unknown): value is string {
  if (typeof value !== 'string' || !ISO_DATE_RE.test(value)) return false
  const [y, m, d] = value.split('-').map(Number)
  const parsed = new Date(Date.UTC(y, m - 1, d))
  return (
    Number.isFinite(parsed.getTime()) &&
    parsed.getUTCFullYear() === y &&
    parsed.getUTCMonth() === m - 1 &&
    parsed.getUTCDate() === d
  )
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

function parseChatDraft(value: unknown): ChatOfferDraft | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null
  const raw = value as Record<string, unknown>
  const draft: ChatOfferDraft = {}
  if (raw.kind !== undefined && raw.kind !== null) {
    const kind = OFFER_KINDS.find((item) => item === raw.kind)
    if (!kind) return null
    draft.kind = kind
  }
  for (const field of ['name', 'sport', 'coach', 'location'] as const) {
    const text = raw[field]
    if (text === undefined || text === null) continue
    if (typeof text !== 'string' || SINGLE_CONTROL_RE.test(text)) return null
    const trimmed = text.trim()
    if (trimmed.length > CHAT_TEXT_MAX[field]) return null
    if (trimmed) draft[field] = trimmed
  }
  for (const field of ['description', 'rules'] as const) {
    const text = raw[field]
    if (text === undefined || text === null) continue
    if (typeof text !== 'string' || MULTI_CONTROL_RE.test(text)) return null
    const trimmed = text.trim()
    if (trimmed.length > CHAT_TEXT_MAX[field]) return null
    if (trimmed) draft[field] = trimmed
  }
  if (raw.capacity !== undefined && raw.capacity !== null) {
    if (
      typeof raw.capacity !== 'number' ||
      !Number.isInteger(raw.capacity) ||
      raw.capacity < 1 ||
      raw.capacity > CAPACITY_MAX
    )
      return null
    draft.capacity = raw.capacity
  }
  for (const field of ['price', 'adultPrice'] as const) {
    const item = raw[field]
    if (item === undefined || item === null) continue
    if (!isValidAmount(item)) return null
    draft[field] = item === 0 ? 0 : item
  }
  for (const field of ['ageFrom', 'ageTo'] as const) {
    const item = raw[field]
    if (item === undefined || item === null) continue
    if (typeof item !== 'number' || !Number.isInteger(item) || item < 0 || item > AGE_MAX)
      return null
    draft[field] = item
  }
  if (raw.weekday !== undefined && raw.weekday !== null) {
    if (
      typeof raw.weekday !== 'number' ||
      !Number.isInteger(raw.weekday) ||
      raw.weekday < 1 ||
      raw.weekday > 7
    )
      return null
    draft.weekday = raw.weekday
  }
  for (const field of ['startDate', 'endDate'] as const) {
    const item = raw[field]
    if (item === undefined || item === null) continue
    if (!isValidIsoDate(item)) return null
    draft[field] = item
  }
  for (const field of ['startTime', 'endTime'] as const) {
    const item = raw[field]
    if (item === undefined || item === null) continue
    if (typeof item !== 'string' || !CLOCK_RE.test(item)) return null
    draft[field] = item
  }
  if (draft.ageFrom !== undefined && draft.ageTo !== undefined && draft.ageFrom > draft.ageTo)
    return null
  if (draft.startDate !== undefined && draft.endDate !== undefined && draft.endDate < draft.startDate)
    return null
  if (draft.startTime !== undefined && draft.endTime !== undefined && draft.endTime <= draft.startTime)
    return null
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

export function parseChatOfferReply(data: unknown): ChatOfferReply {
  if (!data || typeof data !== 'object' || Array.isArray(data)) return CHAT_FAILED
  const raw = data as Record<string, unknown>
  if (raw.status === 'cancelled') return { status: 'cancelled' }
  if (raw.status === 'confirm') {
    return raw.action === 'create' || raw.action === 'publish'
      ? { status: 'confirm', action: raw.action }
      : CHAT_FAILED
  }
  if (raw.status === 'unavailable') {
    return raw.reason === 'off' || raw.reason === 'limit'
      ? { status: 'unavailable', reason: raw.reason }
      : CHAT_FAILED
  }
  const draft =
    raw.draft === undefined || raw.draft === null ? undefined : parseChatDraft(raw.draft)
  if (draft === null) return CHAT_FAILED
  const text = (raw.status === 'proposal' ? raw.note : raw.reply) ?? ''
  if (typeof text !== 'string' || text.length > REPLY_MAX) return CHAT_FAILED
  if (raw.status === 'proposal') {
    return draft && Object.keys(draft).length > 0
      ? { status: 'proposal', draft, ...(text ? { note: text } : {}) }
      : CHAT_FAILED
  }
  const reply = text ? { reply: text } : {}
  if (
    raw.status === 'help' ||
    raw.status === 'form' ||
    raw.status === 'clarify' ||
    raw.status === 'stopped'
  ) {
    return { status: raw.status, ...(draft && Object.keys(draft).length > 0 ? { draft } : {}), ...reply }
  }
  return CHAT_FAILED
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

export async function askMotiOfferChat(input: ChatOfferRequest): Promise<ChatOfferReply> {
  if (!motiOfferEnabled()) return { status: 'unavailable', reason: 'off' }
  try {
    const { data, error } = await supabase.functions.invoke('moti-offer', {
      body: {
        mode: 'chat',
        message: input.message,
        phase: input.phase,
        ...(input.draft ? { draft: input.draft } : {}),
        ...(input.hasPhoto !== undefined ? { hasPhoto: input.hasPhoto } : {}),
        ...(input.as ? { as: input.as } : {}),
      },
      timeout: TIMEOUT_MS,
    })
    return error ? CHAT_FAILED : parseChatOfferReply(data)
  } catch {
    return CHAT_FAILED
  }
}

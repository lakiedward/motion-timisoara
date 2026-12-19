import type { Json } from '@/lib/database.types'
import { isOffline, OFFLINE_ERROR } from '@/lib/connection'
import { supabase } from '@/lib/supabase'

export const CAMP_CANCELLATIONS_QUERY_KEY = ['camp-cancellations'] as const
export const CAMP_DEPOSITS_QUERY_KEY = ['camp-deposits'] as const

export type WithdrawnBy = 'PARTICIPANT' | 'ORGANIZER'
export type CancellationRole = WithdrawnBy | 'ADMIN' | 'STRIPE'
export type CancellationEventKind =
  | 'cancelled'
  | 'organizer_cancelled'
  | 'refund'
  | 'refund_confirmed'
  | 'retained'

export type CancellationEvent = {
  event: CancellationEventKind
  at: string
  role: CancellationRole | null
  name: string | null
  reason: string | null
  refundId: string | null
  amount: number | null
  status: string | null
}

export type CampCancellation = {
  enrollmentId: string
  paymentId: string
  campId: string
  campTitle: string
  participantName: string | null
  cancelledBy: WithdrawnBy | null
  reason: string | null
  cancelledAt: string | null
  organizerCancelledAt: string | null
  currency: string
  collected: number
  returned: number
  owedRefundId: string | null
  owed: number
  undecided: number
  retained: number
  retainedReason: string | null
  terms: string[]
  history: CancellationEvent[]
}

export type CancellationResult = { changed: boolean; owed: number; undecided: number }

type JsonObject = { [key: string]: Json | undefined }

const EVENTS = new Set([
  'cancelled',
  'organizer_cancelled',
  'refund',
  'refund_confirmed',
  'retained',
])
const ROLES = new Set(['PARTICIPANT', 'ORGANIZER', 'ADMIN', 'STRIPE'])

const isObject = (value: Json | undefined): value is JsonObject =>
  !!value && typeof value === 'object' && !Array.isArray(value)
const text = (value: Json | undefined) => (typeof value === 'string' && value.trim() ? value : null)
const sum = (value: Json | undefined) =>
  typeof value === 'number' && Number.isSafeInteger(value) ? value : null

function eventsFrom(value: Json): CancellationEvent[] {
  if (!Array.isArray(value)) return []
  return value.flatMap((item) => {
    if (!isObject(item)) return []
    const event = text(item.event)
    const at = text(item.at)
    if (!event || !EVENTS.has(event) || !at) return []
    const role = text(item.role)
    return [
      {
        event: event as CancellationEventKind,
        at,
        role: role && ROLES.has(role) ? (role as CancellationRole) : null,
        name: text(item.name),
        reason: text(item.reason),
        refundId: text(item.refund_id),
        amount: sum(item.amount),
        status: text(item.status),
      },
    ]
  })
}

function termsFrom(value: Json): string[] {
  if (!isObject(value)) return []
  return [text(value.cancellation), text(value.refund)].filter((term) => term !== null)
}

const CHECK_FIRST = 'Reîncarcă pagina și verifică înainte să încerci din nou.'

export class UnconfirmedActionError extends Error {}

function failure(error: { message: string; code?: string }, fallback: string) {
  const readable = error.code === '22023' || error.code === '42501'
  return new Error(readable && error.message ? error.message : fallback, { cause: error })
}

export async function getCampCancellations(): Promise<CampCancellation[]> {
  const { data, error } = await supabase.rpc('get_camp_cancellations')
  if (error) throw new Error('Nu am putut încărca înscrierile anulate.', { cause: error })
  return (data ?? []).map((row) => ({
    enrollmentId: row.enrollment_id,
    paymentId: row.payment_id,
    campId: row.camp_id,
    campTitle: row.camp_title,
    participantName: row.participant_name || null,
    cancelledBy:
      row.cancelled_by === 'PARTICIPANT' || row.cancelled_by === 'ORGANIZER'
        ? row.cancelled_by
        : null,
    reason: row.reason || null,
    cancelledAt: row.cancelled_at || null,
    organizerCancelledAt: row.organizer_cancelled_at || null,
    currency: row.currency,
    collected: row.collected_amount,
    returned: row.returned_amount,
    owedRefundId: row.owed_refund_id || null,
    owed: row.owed_amount,
    undecided: row.undecided_amount,
    retained: row.retained_amount,
    retainedReason: row.retained_reason || null,
    terms: termsFrom(row.deposit_terms),
    history: eventsFrom(row.history),
  }))
}

export type CampDeposit = { enrollmentId: string; currency: string; collected: number }

export async function getCampDeposits(campId: string): Promise<CampDeposit[]> {
  const { data, error } = await supabase.rpc('get_camp_deposits', { p_camp_id: campId })
  if (error) throw new Error('Nu am putut încărca avansurile taberei.', { cause: error })
  return (data ?? []).map((row) => ({
    enrollmentId: row.enrollment_id,
    currency: row.currency,
    collected: row.collected_amount,
  }))
}

export async function getPaymentEnrollmentId(paymentId: string): Promise<string> {
  const { data, error } = await supabase
    .from('payments')
    .select('enrollment_id')
    .eq('id', paymentId)
    .single()
  if (error) throw new Error('Nu am găsit înscrierea acestei plăți.', { cause: error })
  return data.enrollment_id
}

export async function cancelCampEnrollment(input: {
  enrollmentId: string
  reason?: string
  withdrawnBy?: WithdrawnBy
}): Promise<CancellationResult> {
  if (isOffline()) throw new Error(OFFLINE_ERROR)
  const { data, error } = await supabase.rpc('cancel_camp_enrollment', {
    p_enrollment_id: input.enrollmentId,
    p_reason: input.reason,
    p_withdrawn_by: input.withdrawnBy,
  })
  if (error && !error.code)
    throw new UnconfirmedActionError(
      `Nu am putut verifica dacă înscrierea a fost anulată. ${CHECK_FIRST}`,
      { cause: error },
    )
  if (error) throw failure(error, 'Nu am putut anula înscrierea.')
  const result: JsonObject = isObject(data) ? data : {}
  return {
    changed: result.changed === true,
    owed: sum(result.owed) ?? 0,
    undecided: sum(result.undecided) ?? 0,
  }
}

async function refundAlreadyConfirmed(refundId: string): Promise<boolean | null> {
  const rows = await getCampCancellations().catch(() => null)
  if (!rows) return null
  return rows.some((row) =>
    row.history.some((item) => item.event === 'refund_confirmed' && item.refundId === refundId),
  )
}

export async function confirmCampRefund(refundId: string): Promise<boolean> {
  if (isOffline()) throw new Error(OFFLINE_ERROR)
  const { data, error } = await supabase.rpc('confirm_camp_refund', { p_refund_id: refundId })
  if (!error) return data === true
  const confirmed = isOffline() ? null : await refundAlreadyConfirmed(refundId)
  if (confirmed) return false
  if (confirmed === null && !error.code)
    throw new UnconfirmedActionError(
      `Nu am putut verifica dacă restituirea a fost confirmată. ${CHECK_FIRST}`,
      { cause: error },
    )
  throw failure(error, 'Nu am putut confirma restituirea.')
}

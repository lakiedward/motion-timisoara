import { supabase } from '@/lib/supabase'

export type RefundDue = { id: string; paidAt: string }

export async function getRefundsDue(): Promise<RefundDue[]> {
  const { data, error } = await supabase
    .from('payments')
    .select('id, paid_at, created_at')
    .not('refund_required_at', 'is', null)
    .neq('status', 'REFUNDED')
    .order('paid_at')
  if (error) throw new Error('Nu am putut verifica plățile de rambursat.', { cause: error })
  return data.map((row) => ({ id: row.id, paidAt: row.paid_at ?? row.created_at }))
}

import { supabase } from '@/lib/supabase'
import type { AdminPayment, AdminRefund } from './admin-payments'

export async function getRefundsDue(): Promise<AdminPayment[]> {
  const { data, error } = await supabase.rpc('get_admin_refunds_due')
  if (error) throw new Error('Nu am putut verifica plățile de rambursat.', { cause: error })
  return (data ?? []).map((row) => ({
    ...row,
    refund_due: true,
    refunds: Array.isArray(row.refunds) ? (row.refunds as AdminRefund[]) : [],
  })) as AdminPayment[]
}

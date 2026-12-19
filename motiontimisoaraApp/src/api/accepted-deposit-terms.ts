import { supabase } from '@/lib/supabase'

export async function getAcceptedDepositTerms(paymentId: string): Promise<unknown> {
  const { data, error } = await supabase
    .from('payments')
    .select('deposit_terms' as '*')
    .eq('id', paymentId)
    .single()
  if (error) throw error
  return (data as { deposit_terms?: unknown }).deposit_terms ?? null
}

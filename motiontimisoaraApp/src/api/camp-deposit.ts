import { supabase } from '@/lib/supabase'

export async function confirmCampInstallment(paymentId: string, part: 'DEPOSIT' | 'BALANCE'): Promise<void> {
  const { error } = await supabase.rpc('confirm_camp_installment', {
    p_payment_id: paymentId,
    p_part: part,
  })
  if (error) throw error
}

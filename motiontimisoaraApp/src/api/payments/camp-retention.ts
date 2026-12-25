import { supabase } from '@/lib/supabase'

export async function retainCampDeposit(input: {
  enrollmentId: string
  amount: number
  reason: string
}): Promise<boolean> {
  const { data, error } = await supabase.rpc('retain_camp_deposit', {
    p_enrollment_id: input.enrollmentId,
    p_amount: input.amount,
    p_reason: input.reason,
  })
  if (error) {
    const readable = error.code === '22023' || error.code === '42501'
    const message = readable && error.message ? error.message : 'Nu am putut nota suma reținută.'
    throw new Error(message, { cause: error })
  }
  return data === true
}

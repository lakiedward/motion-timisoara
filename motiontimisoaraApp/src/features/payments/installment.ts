export type Payment = {
  amount: number
  currency: string
  status: string
  deposit_amount?: number
  deposit_paid_at?: string | null
  collected_amount?: number
  balance_amount?: number
}
export function installment(p: Payment) {
  if (!p.deposit_amount) return null
  const final = !!p.deposit_paid_at
  return {
    part: final ? ('BALANCE' as const) : ('DEPOSIT' as const),
    label: final ? 'restul' : 'avansul',
    amount: final ? (p.balance_amount ?? p.amount - p.deposit_amount) : p.deposit_amount,
  }
}

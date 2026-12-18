import type { Payment } from './installment'
import { formatMoney } from '@/lib/money'
export function Installments({ payment: p }: { payment: Payment }) {
  const deposit = p.deposit_amount ?? 0
  const paid =
    p.collected_amount ?? (p.status === 'SUCCEEDED' ? p.amount : p.deposit_paid_at ? deposit : 0)
  const money = (n: number) => formatMoney(n, p.currency)
  if (!['PENDING', 'SUCCEEDED'].includes(p.status) && p.collected_amount == null)
    return (
      <p>
        Total {money(p.amount)} · Avans {money(deposit)}
      </p>
    )
  return (
    <div className="grid grid-cols-2 gap-x-3 text-sm tabular-nums">
      <span>Total {money(p.amount)}</span>
      <span>Avans {money(deposit)}</span>
      <span>Achitat {money(paid)}</span>
      <strong>
        {paid === 0 && p.status === 'PENDING' ? 'Rest după avans' : 'Rest'}{' '}
        {money(
          paid === 0 && p.status === 'PENDING'
            ? p.amount - deposit
            : (p.balance_amount ?? p.amount - paid),
        )}
      </strong>
    </div>
  )
}
export function DepositQuote({
  lines,
  cashAvailable = true,
}: {
  cashAvailable?: boolean
  lines: { id: string; name: string; amount?: number; deposit?: number }[]
}) {
  const total = lines.reduce((s, l) => s + (l.amount ?? 0), 0)
  const due = lines.reduce((s, l) => s + (l.deposit ?? 0), 0)
  return (
    <section
      className="bg-muted space-y-2 rounded-xl p-3 text-sm"
      aria-label="Plată în două tranșe"
    >
      <Installments
        payment={{ amount: total, currency: 'RON', status: 'PENDING', deposit_amount: due }}
      />
      {lines.map((l) => (
        <div key={l.id} className="wrap-anywhere">
          {l.name} ·{' '}
          {l.amount
            ? 'Avans ' +
              formatMoney(l.deposit ?? 0, 'RON') +
              ' · apoi ' +
              formatMoney(l.amount - (l.deposit ?? 0), 'RON')
            : 'Gratuit'}
        </div>
      ))}
      <p>
        Pentru fiecare participant plătitor, organizatorul confirmă separat avansul și restul în
        numerar. Locul se rezervă la înscriere. Înscrierea devine activă după confirmarea plății
        integrale.
      </p>
      {!cashAvailable && (
        <p role="alert">Plata cash nu este disponibilă. Contactează organizatorul.</p>
      )}
    </section>
  )
}

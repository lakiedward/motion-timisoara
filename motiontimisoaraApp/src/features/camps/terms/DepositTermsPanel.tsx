import { keys, questions, type DepositTerms } from './deposit-terms'
export function DepositTermsPanel({ terms, compact }: { terms?: DepositTerms; compact?: boolean }) {
  if (!terms || !keys.some((k) => terms[k])) return null
  return (
    <details open={!compact} className="text-sm">
      <summary className="min-h-touch-target cursor-pointer py-3 font-semibold">
        Condițiile avansului
      </summary>
      <dl className="space-y-2">
        {keys.map(
          (k) =>
            terms[k] && (
              <div key={k}>
                <dt className="font-medium">{questions[k]}</dt>
                <dd className="whitespace-pre-wrap [overflow-wrap:anywhere]">{terms[k]}</dd>
              </div>
            ),
        )}
      </dl>
    </details>
  )
}

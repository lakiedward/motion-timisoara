import { keys, questions, type DepositTerms } from './deposit-terms'
export function DepositTermsPanel({ terms }: { terms?: DepositTerms }) {
  if (!terms || !keys.some((k) => terms[k])) return null
  return (
    <section className="space-y-2 text-sm">
      <h3 className="font-semibold">Condițiile avansului</h3>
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
    </section>
  )
}

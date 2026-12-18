import { keys, organizerCancels, questions, type DepositTerms } from './deposit-terms'
export function DepositTermsPanel({
  terms,
  compact,
  checkout,
}: {
  terms?: DepositTerms
  compact?: boolean
  checkout?: boolean
}) {
  const written = keys.filter((k) => terms?.[k])
  return (
    <div className="space-y-2 text-sm">
      {written.length > 0 && (
        <details open={!compact}>
          <summary className="min-h-touch-target cursor-pointer py-3 font-semibold">
            Condițiile avansului
          </summary>
          <dl className="space-y-2">
            {written.map((k) => (
              <div key={k}>
                <dt className="font-medium">{questions[k]}</dt>
                <dd className="whitespace-pre-wrap [overflow-wrap:anywhere]">{terms?.[k]}</dd>
              </div>
            ))}
          </dl>
        </details>
      )}
      <p>{organizerCancels}</p>
      {checkout && (
        <p className="text-muted-foreground">
          Dacă aceste condiții contrazic regulamentul taberei, se aplică varianta mai favorabilă
          pentru tine. Drepturile tale prevăzute de lege rămân valabile.
        </p>
      )}
    </div>
  )
}

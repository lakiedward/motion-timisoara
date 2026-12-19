import { isMoneyKey, keys, organizerCancels, questions, type DepositTerms } from './deposit-terms'
export function DepositAnswers({
  terms,
  only = keys,
}: {
  terms?: DepositTerms
  only?: typeof keys
}) {
  return (
    <dl className="space-y-2">
      {only
        .filter((k) => terms?.[k])
        .map((k) => (
          <div key={k}>
            <dt className="font-medium">{questions[k]}</dt>
            <dd className="whitespace-pre-wrap [overflow-wrap:anywhere]">{terms?.[k]}</dd>
          </div>
        ))}
    </dl>
  )
}
export function DepositTermsPanel({
  terms,
  compact,
  checkout,
  title = 'Condițiile avansului',
  organizerRule = true,
}: {
  terms?: DepositTerms
  compact?: boolean
  checkout?: boolean
  title?: string
  organizerRule?: boolean
}) {
  const written = keys.filter((k) => terms?.[k])
  const shown = compact ? [] : written.filter(isMoneyKey)
  const folded = written.filter((k) => !shown.includes(k))
  return (
    <div className="space-y-2 text-sm">
      {shown.length > 0 && <DepositAnswers terms={terms} only={shown} />}
      {folded.length > 0 && (
        <details className="relative">
          <summary className="min-h-touch-target cursor-pointer py-3 font-semibold">
            {compact ? title : 'Termene și neplată'}
          </summary>
          <DepositAnswers terms={terms} only={folded} />
        </details>
      )}
      {organizerRule && <p>{organizerCancels}</p>}
      {checkout && (
        <p className="text-muted-foreground">
          Dacă aceste condiții contrazic regulamentul taberei, se aplică varianta mai favorabilă
          pentru tine. Drepturile tale prevăzute de lege rămân valabile.
        </p>
      )}
    </div>
  )
}

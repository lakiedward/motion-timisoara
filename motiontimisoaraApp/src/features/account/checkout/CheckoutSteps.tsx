import { Button } from '@/components/ui/button'
import { Link, useNavigate } from 'react-router-dom'
import { ArrowLeft } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Check } from 'lucide-react'
import { cn } from '@/lib/utils'

export function CheckoutSteps({ steps, current }: { steps: string[]; current: number }) {
  return (
    <ol aria-label="Pașii înscrierii" className="flex items-start">
      {steps.map((label, i) => {
        const done = i < current
        const active = i === current
        return (
          <li
            key={label}
            aria-current={active ? 'step' : undefined}
            className="relative flex flex-1 flex-col items-center gap-2 text-center"
          >
            {i > 0 && (
              <span
                aria-hidden="true"
                className={cn(
                  'absolute top-4 right-1/2 h-0.5 w-full -translate-y-1/2',
                  i <= current ? 'bg-primary' : 'bg-border',
                )}
              />
            )}
            <span
              className={cn(
                'relative grid size-8 place-items-center rounded-full border-2 text-sm font-semibold',
                done && 'bg-primary border-primary text-primary-foreground',
                active && 'border-primary bg-card text-primary',
                !done && !active && 'bg-card text-muted-foreground border-border',
              )}
            >
              {done ? <Check aria-hidden="true" className="size-4" /> : i + 1}
            </span>
            <span
              className={cn(
                'text-xs sm:text-sm',
                active ? 'text-foreground font-semibold' : 'text-muted-foreground',
              )}
            >
              {label}
            </span>
          </li>
        )
      })}
    </ol>
  )
}

export function CheckoutBack() {
  const navigate = useNavigate()
  return (
    <Link
      to={-1 as unknown as string}
      onClick={(e) => {
        e.preventDefault()
        navigate(-1)
      }}
      className="text-muted-foreground hover:text-foreground focus-visible:outline-ring inline-flex min-h-touch-target items-center gap-1 rounded-md text-sm focus-visible:outline-2 focus-visible:outline-offset-2"
    >
      <ArrowLeft className="size-4" /> Înapoi
    </Link>
  )
}
export function CheckoutHeading({ title, label }: { title: string; label: string }) {
  return (
    <div>
      <h1 className="font-display text-2xl font-bold">Finalizează înscrierea</h1>
      <p className="text-muted-foreground mt-2 flex flex-wrap items-center gap-2 text-sm">
        <Badge variant="outline">{label}</Badge>
        <span>{title}</span>
      </p>
    </div>
  )
}

export function CheckoutPriceIssue({
  failed,
  offerFailed,
  error,
  mixed,
  termsChanged,
  pricesReady,
  onAction,
}: {
  failed: boolean
  offerFailed?: boolean
  error: unknown
  termsChanged: boolean
  mixed: boolean
  pricesReady: boolean
  onAction: () => void
}) {
  if (failed)
    return <CheckoutRefreshIssue offerFailed={offerFailed} error={error} retry={onAction} />
  return (
    <div role="alert" className="text-destructive space-y-2 text-sm">
      <p>
        {mixed
          ? 'Pentru a relua plata cu cardul, debifează participanții cu avans. Îi poți înscrie separat.'
          : termsChanged
            ? 'Prețul sau condițiile avansului s-au schimbat. Verifică din nou detaliile.'
            : pricesReady
              ? 'Prețurile s-au schimbat. Revino la Detalii și confirmă suma.'
              : 'Prețul sau eligibilitatea unui participant nu este disponibilă. Verifică din nou selecția.'}
      </p>
      <Button variant="outline" onClick={onAction}>
        {mixed ? 'Modifică selecția' : 'Verifică din nou'}
      </Button>
    </div>
  )
}

function CheckoutRefreshIssue({
  offerFailed,
  error,
  retry,
}: {
  offerFailed?: boolean
  error: unknown
  retry: () => void
}) {
  return (
    <div
      role="alert"
      className="border-destructive/40 bg-destructive/5 space-y-2 rounded-lg border p-3 text-sm"
    >
      <p className="text-destructive">
        {offerFailed
          ? 'Nu am putut actualiza oferta. Verifică din nou înainte de a continua.'
          : 'Nu am putut verifica eligibilitatea: ' +
            (error instanceof Error ? error.message : 'încearcă din nou.')}
      </p>
      <Button type="button" variant="outline" size="sm" onClick={retry}>
        Reîncearcă
      </Button>
    </div>
  )
}

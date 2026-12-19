import { Button } from '@/components/ui/button'
import type { OfferLock } from './useOfferLock'

export function OfferLockNote({ id, text }: { id: string; text?: string }) {
  if (!text) return null
  return (
    <p id={id} className="text-muted-foreground text-sm">
      {text}
    </p>
  )
}

export function OfferLockAlert({
  lock,
  effect = 'Sportul, locația, prețul și moneda rămân blocate.',
}: {
  lock: OfferLock
  effect?: string
}) {
  if (!lock.failed) return null
  return (
    <div role="alert" className="bg-card mt-4 space-y-2 rounded-xl border p-4">
      <p className="text-destructive text-sm">Nu am putut verifica înscrierile. {effect}</p>
      <Button
        type="button"
        variant="outline"
        className="h-touch-target min-h-touch-target"
        onClick={lock.retry}
        aria-label="Reîncearcă verificarea înscrierilor"
      >
        {lock.checking ? 'Se verifică…' : 'Reîncearcă'}
      </Button>
    </div>
  )
}

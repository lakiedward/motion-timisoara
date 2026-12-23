import { ChevronRight, CircleHelp } from 'lucide-react'

import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { cn } from '@/lib/utils'
import { useMoti } from './moti-context'

export function MotiButton({
  variant = 'header',
  onOpen,
}: {
  variant?: 'header' | 'icon' | 'menu' | 'card'
  onOpen?: () => void
}) {
  const moti = useMoti()
  if (!moti) return null
  const open = () => {
    onOpen?.()
    moti.setOpen(true)
  }
  if (variant === 'card') {
    return (
      <section className="space-y-3" aria-label="Ajutor">
        <h2 className="text-muted-foreground text-sm font-semibold">Ajutor</h2>
        <Card className="gap-0 overflow-hidden py-0">
          <button
            type="button"
            onClick={open}
            className="hover:bg-secondary focus-visible:bg-secondary focus-visible:outline-primary flex min-h-14 w-full cursor-pointer items-center gap-3 px-4 py-3 text-left text-sm font-medium focus-visible:outline focus-visible:-outline-offset-2"
          >
            <CircleHelp aria-hidden="true" className="text-primary size-5 shrink-0" />
            <span className="min-w-0 flex-1">Ajutor Moti</span>
            <ChevronRight aria-hidden="true" className="text-muted-foreground size-4 shrink-0" />
          </button>
        </Card>
      </section>
    )
  }
  if (variant === 'menu') {
    return (
      <button
        type="button"
        onClick={open}
        className={cn(
          'text-muted-foreground flex min-h-touch-target w-full cursor-pointer items-center gap-3 rounded-xl px-3 text-sm font-medium transition-colors',
          'hover:bg-secondary hover:text-foreground [&:hover]:bg-secondary [&:hover]:text-foreground',
          'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring',
        )}
      >
        <CircleHelp className="size-4.5" aria-hidden="true" />
        Ajutor Moti
      </button>
    )
  }
  if (variant === 'icon') {
    return (
      <Button variant="ghost" size="icon" aria-label="Ajutor" onClick={open}>
        <CircleHelp aria-hidden="true" />
      </Button>
    )
  }
  return (
    <Button variant="ghost" className="min-w-touch-target px-3" onClick={open}>
      <CircleHelp aria-hidden="true" />
      <span className="sr-only sm:not-sr-only">Ajutor</span>
    </Button>
  )
}

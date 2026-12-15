import { Ban } from 'lucide-react'

export function ClosedClubNote({ closed }: { closed: boolean }) {
  if (!closed) return null
  return (
    <span className="text-destructive flex items-center gap-1 text-sm font-semibold">
      <Ban aria-hidden="true" className="size-3.5 shrink-0" />
      Club neaprobat · înscrieri oprite
    </span>
  )
}

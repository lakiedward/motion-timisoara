import { useEffect } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { Building2, UserRound } from 'lucide-react'

import { useAuth } from '@/lib/auth-context'
import { cn } from '@/lib/utils'
import { portalOfPath, rememberPortalView, type PortalView } from './portal-view'
import { useActingAs } from './use-acting-as'

const OPTIONS: { view: PortalView; label: string; to: string; icon: typeof UserRound }[] = [
  { view: 'coach', label: 'Antrenor', to: '/coach', icon: UserRound },
  { view: 'club', label: 'Club', to: '/club', icon: Building2 },
]

const optionClass = (active: boolean) =>
  cn(
    'min-h-touch-target inline-flex flex-1 cursor-pointer items-center justify-center gap-2 rounded-full px-4 text-sm font-semibold transition-colors',
    'focus-visible:outline-ring focus-visible:outline-2 focus-visible:outline-offset-2',
    active
      ? 'bg-card text-foreground shadow-sm'
      : 'text-muted-foreground hover:text-foreground [&:hover]:text-foreground',
  )

export function PortalViewSwitch() {
  const { user } = useAuth()
  const { pathname } = useLocation()
  const navigate = useNavigate()
  const { canSwitch, view } = useActingAs()
  const userId = user?.id ?? null
  const portal = portalOfPath(pathname)

  useEffect(() => {
    if (canSwitch && userId && portal) rememberPortalView(userId, portal)
  }, [canSwitch, userId, portal])

  if (!canSwitch || !userId) return null

  return (
    <div
      role="group"
      aria-label="Panoul afișat"
      data-testid="portal-view-switch"
      className="bg-muted mb-4 flex w-full max-w-xs gap-1 rounded-full p-1"
    >
      {OPTIONS.map((option) => {
        const active = view === option.view
        return (
          <button
            key={option.view}
            type="button"
            aria-pressed={active}
            className={optionClass(active)}
            onClick={() => {
              if (active) return
              rememberPortalView(userId, option.view)
              navigate(option.to)
            }}
          >
            <option.icon aria-hidden="true" className="size-4" />
            {option.label}
          </button>
        )
      })}
    </div>
  )
}

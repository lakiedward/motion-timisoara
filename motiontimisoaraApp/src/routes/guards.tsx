import { Navigate, Outlet, useLocation } from 'react-router-dom'

import { useAuth } from '@/lib/auth-context'
import { roleHome, type Role } from '@/api/auth'
import { Button } from '@/components/ui/button'
import { useOwnedClub } from '@/features/own-club/use-acting-as'
import { ClubActingContext } from '@/features/own-club/club-acting'

function FullScreenLoader() {
  return (
    <div className="grid min-h-dvh place-items-center">
      <div className="border-primary size-8 animate-spin rounded-full border-2 border-t-transparent" />
    </div>
  )
}

function ProfileLoadError({ message, onRetry }: { message: string; onRetry: () => void }) {
  return (
    <div className="grid min-h-dvh place-items-center p-6">
      <div className="max-w-md space-y-4 text-center">
        <p className="text-foreground text-base font-medium">{message}</p>
        <Button type="button" onClick={onRetry}>
          Reîncearcă
        </Button>
      </div>
    </div>
  )
}

export function RequireAuth() {
  const { user, loading, profileError, refresh } = useAuth()
  const location = useLocation()
  if (loading) return <FullScreenLoader />
  if (profileError)
    return <ProfileLoadError message={profileError} onRetry={() => void refresh()} />
  if (!user) {
    const returnUrl = encodeURIComponent(location.pathname + location.search)
    return <Navigate to={`/login?returnUrl=${returnUrl}`} replace />
  }
  return <Outlet />
}

export function RequireRole({ roles }: { roles: Role[] }) {
  const { user, loading, profileError, refresh } = useAuth()
  const location = useLocation()
  if (loading) return <FullScreenLoader />
  if (profileError)
    return <ProfileLoadError message={profileError} onRetry={() => void refresh()} />
  if (!user) {
    const returnUrl = encodeURIComponent(location.pathname + location.search)
    return <Navigate to={`/login?returnUrl=${returnUrl}`} replace />
  }
  if (!roles.includes(user.role)) return <Navigate to="/" replace />
  return <Outlet />
}

export function RequireClubAccess() {
  const { user, loading, profileError, refresh } = useAuth()
  const owned = useOwnedClub()
  const location = useLocation()
  if (loading) return <FullScreenLoader />
  if (profileError)
    return <ProfileLoadError message={profileError} onRetry={() => void refresh()} />
  if (!user) {
    const returnUrl = encodeURIComponent(location.pathname + location.search)
    return <Navigate to={`/login?returnUrl=${returnUrl}`} replace />
  }
  if (user.role === 'CLUB') return <Outlet />
  if (user.role !== 'COACH') return <Navigate to="/" replace />
  if (owned.loading) return <FullScreenLoader />
  if (owned.error)
    return <ProfileLoadError message="Nu am putut verifica clubul tău." onRetry={owned.refetch} />
  if (!owned.ownedClub) return <Navigate to={roleHome(user.role)} replace />
  return (
    <ClubActingContext.Provider value="club">
      <Outlet />
    </ClubActingContext.Provider>
  )
}

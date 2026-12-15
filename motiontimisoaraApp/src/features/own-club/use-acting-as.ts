import { useSyncExternalStore } from 'react'
import { useLocation } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'

import { getMyClub, type Club } from '@/api/club'
import { useAuth } from '@/lib/auth-context'
import { portalOfPath, readPortalView, subscribePortalView, type PortalView } from './portal-view'

export const ownedClubQueryKey = (userId: string | null | undefined) =>
  ['owned-club', userId ?? null] as const

export function useOwnedClub() {
  const { user } = useAuth()
  const coach = user?.role === 'COACH'
  const query = useQuery({
    queryKey: ownedClubQueryKey(user?.id),
    queryFn: getMyClub,
    enabled: coach,
    retry: false,
    staleTime: 60_000,
  })
  return {
    ownedClub: coach ? ((query.data ?? null) as Club | null) : null,
    loading: coach && query.isPending,
    error: coach && query.isError,
    refetch: () => void query.refetch(),
  }
}

export interface ActingAs {
  view: PortalView | null
  canSwitch: boolean
  ownedClubId: string | null
  clubAs: 'club' | undefined
}

export function useActingAs(): ActingAs {
  const { user } = useAuth()
  const { pathname } = useLocation()
  const { ownedClub } = useOwnedClub()
  const userId = user?.id ?? null
  const stored = useSyncExternalStore(
    subscribePortalView,
    () => readPortalView(userId),
    () => null,
  )
  if (user?.role === 'CLUB') {
    return { view: 'club', canSwitch: false, ownedClubId: null, clubAs: undefined }
  }
  if (user?.role !== 'COACH') {
    return { view: null, canSwitch: false, ownedClubId: null, clubAs: undefined }
  }
  if (!ownedClub) {
    return { view: 'coach', canSwitch: false, ownedClubId: null, clubAs: undefined }
  }
  const view = portalOfPath(pathname) ?? stored ?? 'coach'
  return {
    view,
    canSwitch: true,
    ownedClubId: ownedClub.id,
    clubAs: view === 'club' ? 'club' : undefined,
  }
}

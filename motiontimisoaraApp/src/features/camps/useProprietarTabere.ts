import { useQuery } from '@tanstack/react-query'

import { getMyClub } from '@/api/club'
import { useAuth } from '@/lib/auth-context'
import type { Proprietar } from '@/api/camps-admin'
import { useClubAs } from '@/features/own-club/club-acting'

export function useProprietarTabere(): {
  proprietar: Proprietar
  gata: boolean
  eClub: boolean
  eroare: boolean
  reincearca: () => void
} {
  const { user } = useAuth()
  const clubAs = useClubAs()
  const eClub = user?.role === 'CLUB' || clubAs === 'club'

  const {
    data: club,
    isLoading,
    isError,
    refetch,
  } = useQuery({
    queryKey: ['my-club'],
    queryFn: getMyClub,
    enabled: eClub,
  })

  return {
    proprietar: {
      clubId: eClub ? (club?.id ?? null) : null,
      coachUserId: eClub ? null : (user?.id ?? null),
    },
    gata: eClub ? !isLoading && !isError : !!user,
    eClub,
    eroare: eClub && isError,
    reincearca: () => void refetch(),
  }
}

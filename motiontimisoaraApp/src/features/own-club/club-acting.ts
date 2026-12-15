import { createContext, useContext } from 'react'

export type ClubAs = 'club' | undefined

export const ClubActingContext = createContext<ClubAs>(undefined)

export function useClubAs(): ClubAs {
  return useContext(ClubActingContext)
}

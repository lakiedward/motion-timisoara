import { createContext, useContext } from 'react'

import type { MotiCategory, MotiGuide } from '../../../../supabase/functions/_shared/moti/catalog'
import type { OfferKind } from '@/api/moti-offer'
import type { OfferChatState } from './offer/useOfferChat'
import type { MotiAnswer, MotiContext } from './answer'

export const MOTI_MODEL_LAUNCHED: boolean = false

export interface MotiExchange {
  id: number
  question: string
  answer: MotiAnswer | null
}

export interface MotiState {
  open: boolean
  setOpen: (open: boolean) => void
  context: MotiContext
  exchanges: MotiExchange[]
  ask: (question: string) => void
  pick: (guide: MotiGuide) => void
  browse: (category: MotiCategory) => void
  visitPath: (path: string) => void
  go: (guide: MotiGuide) => void
  offer: OfferChatState | null
  openForm: (kind: OfferKind) => void
}

export const MotiStateContext = createContext<MotiState | null>(null)

export function useMoti(): MotiState | null {
  return useContext(MotiStateContext)
}

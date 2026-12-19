import { useState } from 'react'
import { getTabaraDeEditat } from '@/api/camps-admin'
import { compactTerms, readTerms, type DepositTerms } from './deposit-terms'

type Camp = Awaited<ReturnType<typeof getTabaraDeEditat>>
type Draft = { depositMode?: string; depositTerms?: DepositTerms }

export function useDepositTermsEdit(camp: Camp | undefined) {
  const [saved, setSaved] = useState<{ base: typeof camp; revision: string; terms: DepositTerms }>()
  const conflict = saved && saved.base === camp ? saved : undefined
  const revision = conflict?.revision ?? camp?.deposit_terms_revision
  return {
    conflict: conflict?.terms,
    metadata: (v: Draft) =>
      v.depositMode && v.depositMode !== 'OFF' && v.depositTerms
        ? {
            deposit_terms: compactTerms(v.depositTerms),
            ...(revision ? { expected_deposit_terms_revision: revision } : {}),
          }
        : {},
    readConflict: async (campId: string) => {
      const current = await getTabaraDeEditat(campId).catch(() => null)
      if (!current) return
      setSaved({
        base: camp,
        revision: current.deposit_terms_revision,
        terms: readTerms(current).depositTerms,
      })
    },
  }
}

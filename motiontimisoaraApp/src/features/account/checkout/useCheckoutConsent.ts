import { useState } from 'react'
import type { useCheckoutAcceptance } from './checkout-acceptance'

export function depositAcceptance(installments: boolean, version: string | null | undefined) {
  return installments && version
    ? { depositTermsAccepted: true as const, depositTermsVersion: version }
    : {}
}

export function useCheckoutConsent(
  acceptance: ReturnType<typeof useCheckoutAcceptance>,
  prices: string,
  ready: boolean,
  deposit: boolean,
) {
  const { accepted, setAccepted, acceptedPrices, setAcceptedPrices } = acceptance
  const [acceptedTerms, setTerms] = useState<string | null>(null)
  const sum = ready && accepted && acceptedPrices === prices
  const terms = !deposit || (ready && acceptedTerms === prices)
  return {
    sum,
    terms,
    complete: sum && terms,
    stale: accepted && !sum,
    acceptSum: (value: boolean) => {
      setAccepted(value)
      setAcceptedPrices(prices)
    },
    deposit:
      deposit && ready
        ? {
            checked: terms,
            onCheckedChange: (value: boolean) => setTerms(value ? prices : null),
          }
        : undefined,
    reset: () => {
      setAccepted(false)
      setTerms(null)
    },
  }
}

import { useState } from 'react'

export function useCheckoutConsent(prices: string, ready: boolean, deposit: boolean) {
  const [acceptedSum, setSum] = useState<string | null>(null)
  const [acceptedTerms, setTerms] = useState<string | null>(null)
  const sum = ready && acceptedSum === prices
  const terms = !deposit || (ready && acceptedTerms === prices)
  return {
    sum,
    terms,
    complete: sum && terms,
    stale: acceptedSum !== null && !sum,
    acceptSum: (value: boolean) => setSum(value ? prices : null),
    acceptTerms: (value: boolean) => setTerms(value ? prices : null),
    reset: () => {
      setSum(null)
      setTerms(null)
    },
  }
}

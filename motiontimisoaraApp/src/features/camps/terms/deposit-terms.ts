import { z } from 'zod'
export const questions = {
  depositDue: 'Până când se plătește avansul?',
  balanceDue: 'Până când se plătește restul?',
  nonpayment: 'Ce se întâmplă cu locul dacă o tranșă nu este plătită la timp?',
  cancellation: 'Retragerea participantului și anularea de către organizator',
  refund: 'Ce sume se restituie, de către cine, cum și când?',
}
export const keys = Object.keys(questions) as (keyof typeof questions)[]
export const termsSchema = z.object(
  Object.fromEntries(
    keys.map((k) => [k, z.string().trim().max(2000, 'Maximum 2.000 de caractere.').optional()]),
  ) as Record<keyof typeof questions, z.ZodOptional<z.ZodString>>,
)
export type DepositTerms = z.infer<typeof termsSchema>
export function compactTerms(terms?: DepositTerms) {
  return Object.fromEntries(
    keys.flatMap((k) => (terms?.[k]?.trim() ? [[k, terms[k]!.trim()]] : [])),
  ) as DepositTerms
}
export function readTerms(c: object) {
  const { deposit_terms, deposit_terms_version } = c as {
    deposit_terms?: unknown
    deposit_terms_version?: string | null
  }
  return {
    depositTerms: compactTerms(termsSchema.parse(deposit_terms ?? {})),
    depositTermsVersion: deposit_terms_version ?? null,
  }
}
export function termsMatch(
  quotes: ({ depositAmount?: number; depositTermsVersion?: string | null } | undefined)[],
  offer: { depositTerms?: DepositTerms; depositTermsVersion?: string | null },
) {
  const version = offer.depositTermsVersion ?? null
  return quotes.every(
    (q) =>
      !(q?.depositAmount && q.depositAmount > 0) ||
      ((q.depositTermsVersion ?? null) === version &&
        Boolean(version) === Object.keys(compactTerms(offer.depositTerms)).length > 0),
  )
}

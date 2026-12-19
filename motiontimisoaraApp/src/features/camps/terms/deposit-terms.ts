import { z } from 'zod'
export const questions = {
  depositDue: 'Până când se plătește avansul?',
  balanceDue: 'Până când se plătește restul?',
  nonpayment: 'Ce se întâmplă cu locul dacă o tranșă nu este plătită la timp?',
  cancellation: 'Ce se întâmplă dacă participantul se retrage?',
  refund: 'Ce sumă se restituie la retragere, cum și în cât timp?',
}
export const organizerCancels =
  'Dacă organizatorul anulează tabăra, primești înapoi tot ce ai plătit, inclusiv avansul, în cel mult 14 zile de la anulare.'
export const keys = Object.keys(questions) as (keyof typeof questions)[]
export const termsSchema = z.object(
  Object.fromEntries(
    keys.map((k) => [k, z.string().trim().max(2000, 'Maximum 2.000 de caractere.').optional()]),
  ) as Record<keyof typeof questions, z.ZodOptional<z.ZodString>>,
)
export const moneyKeys = ['cancellation', 'refund'] as const
export const MONEY_ANSWER_LIMIT = 600
export const isMoneyKey = (k: string) => (moneyKeys as readonly string[]).includes(k)
export function longAnswers(terms?: DepositTerms) {
  return moneyKeys.flatMap((k) => {
    const length = terms?.[k]?.trim().length ?? 0
    return length > MONEY_ANSWER_LIMIT
      ? [
          {
            key: k,
            message: `Scurtează textul la cel mult ${MONEY_ANSWER_LIMIT} de caractere. Acum are ${length}.`,
          },
        ]
      : []
  })
}
export type DepositTerms = z.infer<typeof termsSchema>
export function compactTerms(terms?: DepositTerms) {
  return Object.fromEntries(
    keys.flatMap((k) => (terms?.[k]?.trim() ? [[k, terms[k]!.trim()]] : [])),
  ) as DepositTerms
}
export function acceptedTerms(value: unknown) {
  const parsed = termsSchema.safeParse(value ?? {})
  return parsed.success ? compactTerms(parsed.data) : {}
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

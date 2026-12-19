import type { BillingDetails, ChildValidation, EnrollmentKind, PaymentMethod } from '@/api/checkout'

export const KIND_LABEL: Record<EnrollmentKind, string> = {
  COURSE: 'Curs',
  CAMP: 'Tabără',
  ACTIVITY: 'Activitate',
}

export function checkoutStepLabels(
  free: boolean,
  method: PaymentMethod,
  forCamp = false,
): string[] {
  const first = forCamp ? 'Participanți' : 'Copii'
  if (free) return [first, 'Detalii']
  if (method === 'CARD') return [first, 'Detalii', 'Facturare', 'Plată']
  return [first, 'Detalii', 'Plată']
}

export function checkoutParticipantCount(childIds: string[], includeSelf: boolean) {
  return childIds.length + (includeSelf ? 1 : 0)
}

export function checkoutIsFree(selectedCount: number, pricesReady: boolean, total: number) {
  return selectedCount > 0 && pricesReady && total === 0
}

export function enrollmentNeedsCardPayment(total: number, requiresPaymentIntent: boolean) {
  return total > 0 && requiresPaymentIntent
}

export function quoteIsPriced(
  verdict:
    | Pick<ChildValidation, 'eligible' | 'amount' | 'currency' | 'priceVersion'>
    | null
    | undefined,
) {
  return (
    verdict?.eligible === true &&
    Number.isSafeInteger(verdict.amount) &&
    verdict.amount! >= 0 &&
    verdict.currency === 'RON' &&
    Boolean(verdict.priceVersion)
  )
}

export function advanceHint(
  step: string,
  participantCount: number,
  accepted: boolean,
  termsAccepted = true,
) {
  if (step === 'Copii' || step === 'Participanți') {
    return participantCount === 0 ? 'Alege cel puțin un participant ca să continui.' : null
  }
  if (step === 'Detalii') {
    if (!accepted) return 'Bifează confirmarea sumei ca să continui.'
    return termsAccepted ? null : 'Bifează condițiile avansului ca să continui.'
  }
  if (step === 'Facturare') return 'Completează toate datele de facturare ca să continui.'
  return null
}

export const STEP_COPY: Record<string, { title: string; text: string }> = {
  Copii: { title: 'Cine participă?', text: 'Alege copiii pe care îi înscrii.' },
  Participanți: { title: 'Cine participă?', text: 'Alege cine merge în tabără.' },
  Detalii: { title: 'Verifică suma', text: 'Confirmă prețul înainte de plată.' },
  Facturare: { title: 'Date de facturare', text: 'Le folosim pentru chitanța plății cu cardul.' },
  Plată: { title: 'Cum plătești?', text: 'Alege metoda de plată și finalizează înscrierea.' },
}

export function billingIsValid(billing: BillingDetails): boolean {
  return (
    billing.name.trim().length > 1 &&
    /\S+@\S+\.\S+/.test(billing.email) &&
    billing.addressLine1.trim().length > 2 &&
    billing.city.trim().length > 1 &&
    billing.postalCode.trim().length > 2
  )
}

import type { AdultValidation } from '@/api/checkout'
import type { SummaryLine } from './CheckoutOrderSummary'
export function orderLines(
  selected: string[],
  children: { id: string; name: string }[],
  verdictFor: (id: string) => ChildValidation | undefined,
  adult: AdultValidation | null,
): SummaryLine[] {
  return [
    ...selected.map((cid) => ({
      id: cid,
      name: children.find((c) => c.id === cid)?.name ?? '',
      amount: verdictFor(cid)?.amount,
      deposit: verdictFor(cid)?.depositAmount,
      snapshot: verdictFor(cid)?.pricingSnapshot,
    })),
    ...(adult
      ? [
          {
            id: adult.adultProfileId,
            name: adult.name,
            adult: true,
            amount: adult.amount,
            deposit: adult.depositAmount,
            snapshot: adult.pricingSnapshot,
          },
        ]
      : []),
  ]
}

export function campPaymentPlan(
  quotes: (Pick<ChildValidation, 'amount' | 'depositAmount'> | undefined)[],
  configured: boolean,
) {
  // A prior card payment keeps its explicit zero even if new bookings require a deposit.
  const paying = quotes.filter((q) => (q?.amount ?? 0) > 0)
  const installments = paying.some((q) => (q?.depositAmount ?? 0) > 0)
  const mixed = installments && paying.some((q) => q?.depositAmount === 0)
  const validDeposits = paying.every((q) => {
    const part = q?.depositAmount
    if (part === undefined) return !configured && !installments
    return (
      Number.isSafeInteger(part) &&
      (installments ? part > 0 && part < (q?.amount ?? 0) : part === 0)
    )
  })
  return { installments, mixed, validDeposits }
}

export function stepCopy(step: string, installments: boolean) {
  return installments && step === 'Plată'
    ? {
        title: 'Plată cash în două tranșe',
        text: 'Finalizează înscrierea fără debitarea cardului.',
      }
    : STEP_COPY[step]
}

import { supabase } from '@/lib/supabase'
import type { PriceSnapshot } from '../../../supabase/functions/_shared/price-snapshot'
import { choiceRequest, type CheckoutChoice } from '@/lib/course-packages/checkout-choice'

export type EnrollmentKind = 'COURSE' | 'CAMP' | 'ACTIVITY'
export type PaymentMethod = 'CARD' | 'CASH'

export async function getCheckoutCamp(id: string | null, slug: string | null) {
  if (!id && !slug) return null
  const query = supabase.from('camps').select('*')
  const { data, error } = await (slug ? query.eq('slug', slug) : query.eq('id', id!)).maybeSingle()
  if (error) throw error
  return data
}

export interface BillingDetails {
  name: string
  email: string
  addressLine1: string
  city: string
  postalCode: string
}

export interface ChildValidation {
  childId: string
  name: string
  eligible: boolean
  severity?: 'error' | 'warning'
  reason?: string
  amount?: number
  currency?: string
  depositAmount?: number
  depositTermsVersion?: string | null
  priceVersion?: string
  pricingSnapshot?: PriceSnapshot
}

export interface AdultValidation {
  adultProfileId: string
  name: string
  eligible: boolean
  severity?: 'error' | 'warning'
  reason?: string
  amount?: number
  currency?: string
  depositAmount?: number
  depositTermsVersion?: string | null
  priceVersion?: string
  pricingSnapshot?: PriceSnapshot
}

export interface ValidationResponse {
  results: ChildValidation[]
  adult?: AdultValidation | null
  capacity: { available: number | null; requested: number; sufficient: boolean }
  allowCash: boolean
  cardAvailable?: boolean
}

export interface CreateEnrollmentResponse {
  enrollmentId: string
  enrollmentIds: string[]
  requiresPaymentIntent: boolean
  prices?: { childId?: string; adultProfileId?: string; amount: number; currency: string }[]
}

interface FunctionErrorBody {
  error?: string
  code?: string
}

export class EnrollmentRequestError extends Error {
  code?: string

  constructor(message: string, code?: string) {
    super(message)
    this.name = 'EnrollmentRequestError'
    this.code = code
  }
}

export const CHECKOUT_SERVER_UNREACHABLE =
  'Nu am putut contacta serverul. Verifică conexiunea și încearcă din nou.'

export const PARENT_ACCOUNT_REQUIRED = 'Înscrierile se fac dintr-un cont de părinte.'

const SERVER_MESSAGES: Record<string, string> = {
  'Only parents can enroll children': PARENT_ACCOUNT_REQUIRED,
  'kind, entityId and childIds are required': 'Selectează cel puțin un participant.',
  'Failed to load children': 'Nu am putut încărca lista de copii. Încearcă din nou.',
  'Children not found': 'Nu am găsit copiii selectați. Reîncarcă pagina.',
  'Course not found': 'Nu am găsit acest curs. Poate a fost șters.',
  'Camp not found': 'Nu am găsit această tabără. Poate a fost ștearsă.',
  'Activity not found': 'Nu am găsit această activitate. Poate a fost ștearsă.',
  'Course is not active': 'Cursul nu mai primește înscrieri.',
  'Activity is not active': 'Activitatea nu mai primește înscrieri.',
  'Cash payments not allowed for this camp': 'La această tabără se plătește doar cu cardul.',
  'Method not allowed': CHECKOUT_SERVER_UNREACHABLE,
}

export function checkoutErrorMessage(message: string): string {
  const known = SERVER_MESSAGES[message]
  if (known) return known
  const enrolled = /^Child already enrolled: (.+)$/.exec(message)
  if (enrolled) return `${enrolled[1].trim()} are deja o înscriere aici.`
  const spots = /^Not enough spots\. Requested: (\d+), Available: (\d+)$/.exec(message)
  if (spots) return `Locuri insuficiente: mai sunt ${spots[2]}, ai nevoie de ${spots[1]}.`
  return message
}

export async function invokeCheckoutFunction<T>(
  name: string,
  body: Record<string, unknown>,
): Promise<T> {
  const { data, error } = await supabase.functions.invoke(name, { body })
  if (error) {
    const details = (data as FunctionErrorBody | null)?.error
      ? (data as FunctionErrorBody)
      : await readFunctionError(error)
    throw new EnrollmentRequestError(
      details?.error ? checkoutErrorMessage(details.error) : CHECKOUT_SERVER_UNREACHABLE,
      details?.code,
    )
  }
  if ((data as { error?: string } | null)?.error) {
    const details = data as FunctionErrorBody
    throw new EnrollmentRequestError(checkoutErrorMessage(details.error!), details.code)
  }
  return data as T
}

async function readFunctionError(error: unknown): Promise<FunctionErrorBody | null> {
  const context = (error as { context?: Response }).context
  if (!context || typeof context.json !== 'function') return null
  try {
    const parsed = await context.json()
    return parsed?.error ? parsed : null
  } catch {
    return null
  }
}

export function validateEnrollment(
  kind: EnrollmentKind,
  entityId: string,
  childIds: string[],
  choice: CheckoutChoice = { sessions: 1 },
): Promise<ValidationResponse> {
  return invokeCheckoutFunction<ValidationResponse>('validate-enrollment', {
    kind,
    entityId,
    childIds,
    ...choiceRequest(choice),
  })
}

export async function createEnrollment(input: {
  kind: EnrollmentKind
  entityId: string
  childIds: string[]
  includeSelf?: boolean
  paymentMethod: PaymentMethod
  sessionPackageSize?: number
  coursePackageId?: string
  priceVersions?: Record<string, string>
  billingDetails?: BillingDetails
  acceptance?: {
    termsVersion: string
    rulesFingerprint?: string
    depositTermsAccepted?: true
    depositTermsVersion?: string
  }
}): Promise<CreateEnrollmentResponse> {
  const data = await invokeCheckoutFunction<CreateEnrollmentResponse>('create-enrollment', input)
  const enrollmentIds =
    data.enrollmentIds?.length > 0
      ? data.enrollmentIds
      : data.enrollmentId
        ? [data.enrollmentId]
        : []
  if (enrollmentIds.length === 0) {
    throw new Error('Nu s-au creat înscrieri. Încearcă din nou.')
  }
  return {
    enrollmentId: data.enrollmentId ?? enrollmentIds[0],
    enrollmentIds,
    requiresPaymentIntent: data.requiresPaymentIntent,
    prices: data.prices,
  }
}

export interface PaymentIntentResponse {
  clientSecret: string
  alreadySucceeded?: boolean
  alreadyProcessing?: boolean
  amount?: number
  currency?: string
  testMode?: boolean
}

export function createPaymentIntent(enrollmentId: string): Promise<PaymentIntentResponse> {
  return invokeCheckoutFunction<PaymentIntentResponse>('create-payment-intent', { enrollmentId })
}

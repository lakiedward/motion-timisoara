import { supabase } from '@/lib/supabase'

export type StripeConnectStatus = {
  hasAccount: boolean
  onboardingComplete: boolean
  chargesEnabled: boolean
  payoutsEnabled: boolean
  requiresAction: boolean
  accountId?: string
}

export type StripeActingAs = 'club'

const STRIPE_NOT_CONFIGURED = 'stripe_not_configured'

export class StripeUnavailableError extends Error {
  readonly reason: 'not_configured' | 'unreachable'

  constructor(reason: 'not_configured' | 'unreachable', message: string) {
    super(message)
    this.name = 'StripeUnavailableError'
    this.reason = reason
  }
}

export function isStripeUnavailable(err: unknown): err is StripeUnavailableError {
  return err instanceof StripeUnavailableError
}

type FunctionErrorBody = { error?: string; code?: string } | null

async function readFunctionError(
  error: unknown,
): Promise<{ hasResponse: boolean; status: number | null; body: FunctionErrorBody }> {
  const context = (error as { context?: Response }).context
  if (!context || typeof context.json !== 'function') {
    return { hasResponse: false, status: null, body: null }
  }
  try {
    return {
      hasResponse: true,
      status: context.status ?? null,
      body: (await context.json()) as FunctionErrorBody,
    }
  } catch {
    return { hasResponse: true, status: context.status ?? null, body: null }
  }
}

const NOT_CONFIGURED_MESSAGE = 'Plățile cu cardul nu sunt încă activate pe platformă.'

async function invokeStripeConnect<T>(action: string, as?: StripeActingAs): Promise<T> {
  const body = as ? { action, as } : { action }
  const { data, error } = await supabase.functions.invoke('stripe-connect', { body })
  const payload = data as FunctionErrorBody

  if (error) {
    const { hasResponse, status, body: errorBody } = await readFunctionError(error)
    const code = payload?.code ?? errorBody?.code
    const message = payload?.error ?? errorBody?.error ?? null

    if (code === STRIPE_NOT_CONFIGURED) {
      throw new StripeUnavailableError('not_configured', message ?? NOT_CONFIGURED_MESSAGE)
    }

    if (message) throw new Error(message)

    if (!hasResponse || status === 404) {
      throw new StripeUnavailableError('unreachable', 'Serviciul de plăți nu răspunde deocamdată.')
    }

    throw new Error(error.message)
  }

  if (payload?.code === STRIPE_NOT_CONFIGURED) {
    throw new StripeUnavailableError('not_configured', payload.error ?? NOT_CONFIGURED_MESSAGE)
  }
  if (payload?.error) throw new Error(payload.error)

  return data as T
}

export function refreshStripeStatus(as?: StripeActingAs): Promise<StripeConnectStatus> {
  return invokeStripeConnect<StripeConnectStatus>('refresh-status', as)
}

export function getStripeDashboardLink(as?: StripeActingAs): Promise<{ url: string }> {
  return invokeStripeConnect<{ url: string }>('dashboard-link', as)
}

export async function startStripeOnboarding(as?: StripeActingAs): Promise<string> {
  await invokeStripeConnect<{ accountId?: string }>('create-account', as)
  const { url } = await invokeStripeConnect<{ url: string }>('onboarding-link', as)
  if (!url) throw new Error('Nu am putut deschide configurarea Stripe.')
  return url
}

import { isNative } from '@/lib/platform'

export const NATIVE_BUILD = import.meta.env.VITE_NATIVE_BUILD === '1'

export const SUBSCRIPTIONS_OFFERED: boolean = false

export const SUBSCRIPTION_HIDDEN_NOTICE = 'Profilul tău nu apare acum în căutare.'

function webRuntime(): boolean {
  return !NATIVE_BUILD && !isNative()
}

export function subscriptionSalesAllowed(): boolean {
  return SUBSCRIPTIONS_OFFERED && webRuntime()
}

export function webOnly<T>(items: readonly T[]): T[] {
  return webRuntime() ? [...items] : []
}

export function subscriptionOnly<T>(items: readonly T[]): T[] {
  return subscriptionSalesAllowed() ? [...items] : []
}

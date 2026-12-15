import { afterEach, describe, expect, it, vi } from 'vitest'

const platform = vi.hoisted(() => ({ native: false }))

vi.mock('@/lib/platform', () => ({ isNative: () => platform.native }))

import {
  NATIVE_BUILD,
  SUBSCRIPTIONS_OFFERED,
  SUBSCRIPTION_HIDDEN_NOTICE,
  subscriptionOnly,
  subscriptionSalesAllowed,
  webOnly,
} from '@/lib/store-compliance'

afterEach(() => {
  platform.native = false
})

describe('store compliance', () => {
  it('offers no subscription in the web build: organizer accounts are free', () => {
    expect(NATIVE_BUILD).toBe(false)
    expect(SUBSCRIPTIONS_OFFERED).toBe(false)
    expect(subscriptionSalesAllowed()).toBe(false)
    expect(subscriptionOnly([{ path: '/preturi' }])).toEqual([])
  })

  it('keeps web-only surfaces on the web', () => {
    expect(webOnly([{ path: '/oauth/consent' }])).toEqual([{ path: '/oauth/consent' }])
  })

  it('hides web-only surfaces when a web build runs inside the native shell', () => {
    platform.native = true
    expect(subscriptionSalesAllowed()).toBe(false)
    expect(webOnly([{ path: '/oauth/consent' }])).toEqual([])
  })

  it('keeps the native notice free of prices, links and payment instructions', () => {
    expect(SUBSCRIPTION_HIDDEN_NOTICE).not.toMatch(/lei|abonament|plăt|http|\//i)
  })
})

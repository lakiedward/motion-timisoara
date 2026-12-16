import { beforeEach, expect, test } from 'vitest'

import { loginDestination } from '@/features/auth/return-url'
import { portalHome, portalOfPath, readPortalView, rememberPortalView } from './portal-view'

beforeEach(() => {
  window.localStorage.clear()
})

test('the portal follows the route prefix', () => {
  expect(portalOfPath('/club')).toBe('club')
  expect(portalOfPath('/club/stripe/onboarding/complete')).toBe('club')
  expect(portalOfPath('/coach/courses')).toBe('coach')
  expect(portalOfPath('/stripe/onboarding/complete')).toBe('coach')
  expect(portalOfPath('/clubs')).toBeNull()
  expect(portalOfPath('/cont')).toBeNull()
})

test('the remembered view is kept per account on this device', () => {
  rememberPortalView('coach-1', 'club')
  expect(readPortalView('coach-1')).toBe('club')
  expect(readPortalView('coach-2')).toBeNull()
  expect(portalHome({ id: 'coach-1', role: 'COACH' })).toBe('/club')
  expect(portalHome({ id: 'coach-2', role: 'COACH' })).toBe('/coach')
})

test('only a coach lands on the remembered club view', () => {
  rememberPortalView('user-1', 'club')
  expect(portalHome({ id: 'user-1', role: 'PARENT' })).toBe('/account')
  expect(portalHome({ id: 'user-1', role: 'ADMIN' })).toBe('/admin')
  expect(portalHome({ id: 'user-1', role: 'CLUB' })).toBe('/club')
})

test('after sign-in a coach may return to a club page; the route guard checks ownership', () => {
  expect(loginDestination('COACH', '/club/stripe')).toBe('/club/stripe')
  expect(loginDestination('PARENT', '/club/stripe')).toBe('/account')
  expect(loginDestination('COACH', undefined, '/club')).toBe('/club')
  expect(loginDestination('COACH', undefined)).toBe('/coach')
})

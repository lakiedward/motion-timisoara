import { roleHome, type Role } from '@/api/auth'

export type PortalView = 'coach' | 'club'

const STORAGE_PREFIX = 'motion.portal-view.'
const listeners = new Set<() => void>()

export function readPortalView(userId: string | null | undefined): PortalView | null {
  if (!userId) return null
  try {
    const value = window.localStorage.getItem(STORAGE_PREFIX + userId)
    return value === 'club' || value === 'coach' ? value : null
  } catch {
    return null
  }
}

export function rememberPortalView(userId: string, view: PortalView) {
  if (readPortalView(userId) === view) return
  try {
    window.localStorage.setItem(STORAGE_PREFIX + userId, view)
  } catch {
    return
  }
  listeners.forEach((listener) => listener())
}

export function subscribePortalView(listener: () => void) {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

const within = (pathname: string, prefix: string) =>
  pathname === prefix || pathname.startsWith(`${prefix}/`)

export function portalOfPath(pathname: string): PortalView | null {
  if (within(pathname, '/club')) return 'club'
  if (within(pathname, '/coach') || within(pathname, '/stripe')) return 'coach'
  return null
}

export function portalHome(user: { id: string; role: Role }): string {
  if (user.role === 'COACH' && readPortalView(user.id) === 'club') return '/club'
  return roleHome(user.role)
}

import { useSearchParams } from 'react-router-dom'
import { roleHome, type Role } from '@/api/auth'
import { validReturnPath } from '@/lib/auth/return-path'
import { coachReturnPath, isCoachContinuation } from './coach/continuation'

export function useReturnUrl(): string | undefined {
  const [params] = useSearchParams()
  return validReturnPath(params.get('returnUrl') || params.get('redirect'))
}

export function withReturnUrl(path: string, returnUrl: string | undefined): string {
  return returnUrl ? `${path}?returnUrl=${encodeURIComponent(returnUrl)}` : path
}

export function loginDestination(
  role: Role,
  returnUrl: string | undefined,
  home: string = roleHome(role),
): string {
  const destination = validReturnPath(returnUrl)
  if (!destination) return home
  if (isCoachContinuation(destination)) return destination
  if (!coachReturnPath(destination)) return home

  const pathname = decodeURIComponent(destination.split(/[?#]/, 1)[0])
    .toLowerCase()
    .replace(/\/+$/, '')
  if (pathname === '' || pathname === '/cont' || pathname === '/account') return home

  const [, portal] = pathname.split('/')
  if (portal === 'admin' && role !== 'ADMIN') return home
  if (portal === 'club' && role !== 'CLUB' && role !== 'COACH') return home
  if ((portal === 'coach' || portal === 'stripe') && role !== 'COACH' && role !== 'ADMIN')
    return home

  return destination
}

export function welcomeChildPath(returnUrl: string | undefined): string {
  const path = '/account/child/new?bun-venit=1'
  return returnUrl ? `${path}&returnUrl=${encodeURIComponent(returnUrl)}` : path
}

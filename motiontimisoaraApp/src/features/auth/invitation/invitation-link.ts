import { isNative } from '@/lib/platform'

export const INVITATION_LINK_DAYS = 14
export const INVITATION_LINK_USES = 1

const PUBLIC_SITE = 'https://motionromania.ro'
const DAY_MS = 24 * 60 * 60 * 1000

export function invitationPath(code: string): string {
  return `/invitatie/${encodeURIComponent(code.trim())}`
}

export function invitationUrl(origin: string, code: string, native = isNative()): string {
  const base =
    !native && /^https?:\/\//.test(origin) ? origin.replace(/\/+$/, '') : PUBLIC_SITE
  return `${base}${invitationPath(code)}`
}

export function invitationExpiry(now: Date = new Date()): string {
  return new Date(now.getTime() + INVITATION_LINK_DAYS * DAY_MS).toISOString()
}

export function invitationMessage(clubName: string, url: string): string {
  return `Ai primit invitație să te înscrii în Motion România ca antrenor la clubul ${clubName.trim()}. Deschide linkul: ${url}`
}

export type ShareOutcome = 'shared' | 'cancelled' | 'copied' | 'failed'

export async function shareInvitation(message: string): Promise<ShareOutcome> {
  if (typeof navigator.share === 'function') {
    try {
      await navigator.share({ text: message })
      return 'shared'
    } catch (error) {
      if (error instanceof DOMException && error.name === 'AbortError') return 'cancelled'
    }
  }
  try {
    if (!navigator.clipboard?.writeText) return 'failed'
    await navigator.clipboard.writeText(message)
    return 'copied'
  } catch {
    return 'failed'
  }
}

export function isInvitationCode(value: string | undefined): value is string {
  if (typeof value !== 'string') return false
  const code = value.trim()
  return code.length >= 5 && code.length <= 128
}

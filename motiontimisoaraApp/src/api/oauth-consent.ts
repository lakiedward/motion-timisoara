import { supabase } from '@/lib/supabase'
import type { Role } from './auth'

export const OAUTH_CONSENT_ERROR = 'Nu am putut încărca cererea de acces. Încearcă din nou.'
export const OAUTH_CONSENT_INVALID =
  'Cererea de acces nu mai este valabilă. Pornește din nou conectarea din asistentul tău.'
export const OAUTH_ROLE_REFUSED = 'Asistenții AI se pot conecta doar la conturi de antrenor sau club.'

export type OAuthConsentRequest =
  | {
      kind: 'consent'
      authorizationId: string
      clientName: string
      clientHost: string | null
      redirectHost: string | null
      email: string
      role: Role | null
      allowed: boolean
    }
  | { kind: 'redirect'; url: string }

export class OAuthConsentError extends Error {
  readonly invalid: boolean

  constructor(message: string, invalid: boolean) {
    super(message)
    this.invalid = invalid
  }
}

function hostOf(value: string | null | undefined): string | null {
  if (!value) return null
  try {
    return new URL(value).host || null
  } catch {
    return null
  }
}

function failure(error: { status?: number; message?: string } | null): OAuthConsentError {
  const invalid = !!error && [400, 404, 410].includes(error.status ?? 0)
  return new OAuthConsentError(invalid ? OAUTH_CONSENT_INVALID : OAUTH_CONSENT_ERROR, invalid)
}

async function currentRole(): Promise<Role | null> {
  const { data, error } = await supabase.rpc('my_profile')
  if (error) throw new OAuthConsentError(OAUTH_CONSENT_ERROR, false)
  const row = Array.isArray(data) ? data[0] : data
  if (!row || row.enabled === false) return null
  return (row.role as Role) ?? null
}

export function isOAuthRoleAllowed(role: Role | null): boolean {
  return role === 'COACH' || role === 'CLUB'
}

export async function getOAuthRequest(authorizationId: string): Promise<OAuthConsentRequest> {
  if (!authorizationId) throw new OAuthConsentError(OAUTH_CONSENT_INVALID, true)
  const { data, error } = await supabase.auth.oauth.getAuthorizationDetails(authorizationId)
  if (error || !data) throw failure(error)
  if (!('authorization_id' in data)) return { kind: 'redirect', url: data.redirect_url }
  const role = await currentRole()
  return {
    kind: 'consent',
    authorizationId: data.authorization_id,
    clientName: data.client.name || 'Asistent AI',
    clientHost: hostOf(data.client.uri),
    redirectHost: hostOf(data.redirect_uri),
    email: data.user.email,
    role,
    allowed: isOAuthRoleAllowed(role),
  }
}

export async function approveOAuthRequest(authorizationId: string): Promise<string> {
  const role = await currentRole()
  if (!isOAuthRoleAllowed(role)) throw new OAuthConsentError(OAUTH_ROLE_REFUSED, false)
  const { data, error } = await supabase.auth.oauth.approveAuthorization(authorizationId, {
    skipBrowserRedirect: true,
  })
  if (error || !data?.redirect_url) throw failure(error)
  return data.redirect_url
}

export async function denyOAuthRequest(authorizationId: string): Promise<string> {
  const { data, error } = await supabase.auth.oauth.denyAuthorization(authorizationId, {
    skipBrowserRedirect: true,
  })
  if (error || !data?.redirect_url) throw failure(error)
  return data.redirect_url
}

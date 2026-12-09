import { beforeEach, expect, test, vi } from 'vitest'

import {
  OAUTH_CONSENT_INVALID,
  OAUTH_ROLE_REFUSED,
  approveOAuthRequest,
  denyOAuthRequest,
  getOAuthRequest,
} from './oauth-consent'
import { supabase } from '@/lib/supabase'

vi.mock('@/lib/supabase', () => ({
  supabase: {
    rpc: vi.fn(),
    auth: {
      oauth: {
        getAuthorizationDetails: vi.fn(),
        approveAuthorization: vi.fn(),
        denyAuthorization: vi.fn(),
      },
    },
  },
}))

const rpc = vi.mocked(supabase.rpc)
const oauth = vi.mocked(supabase.auth.oauth)

const details = {
  authorization_id: 'auth-1',
  redirect_uri: 'https://claude.ai/api/mcp/auth_callback',
  client: { id: 'c1', name: 'Claude', uri: 'https://claude.ai', logo_uri: '' },
  user: { id: 'u1', email: 'antrenor@example.com' },
  scope: 'email',
}

function profile(role: string, enabled = true) {
  rpc.mockResolvedValue({ data: [{ role, enabled }], error: null } as never)
}

beforeEach(() => {
  vi.clearAllMocks()
})

test('un antrenor vede cererea cu numele asistentului și gazdele', async () => {
  oauth.getAuthorizationDetails.mockResolvedValue({ data: details, error: null } as never)
  profile('COACH')
  await expect(getOAuthRequest('auth-1')).resolves.toEqual({
    kind: 'consent',
    authorizationId: 'auth-1',
    clientName: 'Claude',
    clientHost: 'claude.ai',
    redirectHost: 'claude.ai',
    email: 'antrenor@example.com',
    role: 'COACH',
    allowed: true,
  })
})

test('un părinte primește cererea marcată ca nepermisă și nu poate aproba', async () => {
  oauth.getAuthorizationDetails.mockResolvedValue({ data: details, error: null } as never)
  profile('PARENT')
  await expect(getOAuthRequest('auth-1')).resolves.toMatchObject({ allowed: false, role: 'PARENT' })
  await expect(approveOAuthRequest('auth-1')).rejects.toThrow(OAUTH_ROLE_REFUSED)
  expect(oauth.approveAuthorization).not.toHaveBeenCalled()
})

test('un cont dezactivat nu poate aproba', async () => {
  profile('CLUB', false)
  await expect(approveOAuthRequest('auth-1')).rejects.toThrow(OAUTH_ROLE_REFUSED)
})

test('consimțământul dat deja trimite direct înapoi la asistent', async () => {
  oauth.getAuthorizationDetails.mockResolvedValue({
    data: { redirect_url: 'https://claude.ai/cb?code=x' },
    error: null,
  } as never)
  await expect(getOAuthRequest('auth-1')).resolves.toEqual({
    kind: 'redirect',
    url: 'https://claude.ai/cb?code=x',
  })
})

test('o cerere expirată are mesajul de cerere nevalabilă', async () => {
  oauth.getAuthorizationDetails.mockResolvedValue({
    data: null,
    error: { status: 404, message: 'not found' },
  } as never)
  await expect(getOAuthRequest('auth-1')).rejects.toThrow(OAUTH_CONSENT_INVALID)
})

test('aprobarea și refuzul întorc adresa de revenire fără redirect automat', async () => {
  profile('CLUB')
  oauth.approveAuthorization.mockResolvedValue({
    data: { redirect_url: 'https://a/cb?code=1' },
    error: null,
  } as never)
  oauth.denyAuthorization.mockResolvedValue({
    data: { redirect_url: 'https://a/cb?error=access_denied' },
    error: null,
  } as never)
  await expect(approveOAuthRequest('auth-1')).resolves.toBe('https://a/cb?code=1')
  await expect(denyOAuthRequest('auth-1')).resolves.toBe('https://a/cb?error=access_denied')
  expect(oauth.approveAuthorization).toHaveBeenCalledWith('auth-1', { skipBrowserRedirect: true })
})

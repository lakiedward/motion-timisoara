import { beforeEach, expect, test, vi } from 'vitest'

import {
  assistantInboxAccess,
  ASSISTANT_DISCONNECT_ERROR,
  ASSISTANTS_LOAD_ERROR,
  disconnectAssistant,
  listConnectedAssistants,
} from './oauth-grants'
import { supabase } from '@/lib/supabase'

vi.mock('@/lib/supabase', () => ({
  supabase: {
    rpc: vi.fn(),
    auth: {
      oauth: {
        listGrants: vi.fn(),
        revokeGrant: vi.fn(),
      },
    },
  },
}))

const oauth = vi.mocked(supabase.auth.oauth)

beforeEach(() => {
  vi.clearAllMocks()
})

test('lists connected assistants, newest first, with the website host', async () => {
  oauth.listGrants.mockResolvedValue({
    data: [
      {
        client: { id: 'c1', name: 'Claude', uri: 'https://claude.ai', logo_uri: '' },
        scopes: ['email'],
        granted_at: '2026-12-01T10:00:00Z',
      },
      {
        client: { id: 'c2', name: ' ', uri: 'not a url', logo_uri: '' },
        scopes: ['email'],
        granted_at: '2026-12-09T10:00:00Z',
      },
    ],
    error: null,
  } as never)

  await expect(listConnectedAssistants()).resolves.toEqual([
    { clientId: 'c2', name: 'Asistent AI', host: null, connectedAt: '2026-12-09T10:00:00Z' },
    { clientId: 'c1', name: 'Claude', host: 'claude.ai', connectedAt: '2026-12-01T10:00:00Z' },
  ])
})

test('a failed list shows a Romanian error', async () => {
  oauth.listGrants.mockResolvedValue({ data: null, error: new Error('boom') } as never)
  await expect(listConnectedAssistants()).rejects.toThrow(ASSISTANTS_LOAD_ERROR)
})

test('disconnecting revokes the grant of that assistant', async () => {
  oauth.revokeGrant.mockResolvedValue({ data: {}, error: null } as never)
  await disconnectAssistant('c1')
  expect(oauth.revokeGrant).toHaveBeenCalledWith({ clientId: 'c1' })
})

test('a failed disconnect shows a Romanian error', async () => {
  oauth.revokeGrant.mockResolvedValue({ data: null, error: new Error('boom') } as never)
  await expect(disconnectAssistant('c1')).rejects.toThrow(ASSISTANT_DISCONNECT_ERROR)
})

test('sends the original OAuth timestamp, including microseconds, and checks boolean results', async () => {
  const a = {
    clientId: 'client',
    connectedAt: '2026-12-01T10:00:00.123456+00:00',
    name: 'Test',
    host: null,
  }
  const args = { p_client_id: 'client', p_granted_at: a.connectedAt }
  const rpc = vi.mocked(supabase.rpc)
  rpc.mockResolvedValue({ data: false, error: null } as never)
  expect(await assistantInboxAccess(a)).toBe(false)
  expect(rpc).toHaveBeenCalledWith('mcp_inbox_access', args)
  await expect(assistantInboxAccess(a, true)).rejects.toThrow()
  expect(rpc).toHaveBeenCalledWith('set_mcp_inbox_access', { ...args, p_enabled: true })
  expect(await assistantInboxAccess(a, false)).toBe(false)
  expect(rpc).toHaveBeenCalledWith('set_mcp_inbox_access', { ...args, p_enabled: false })
})

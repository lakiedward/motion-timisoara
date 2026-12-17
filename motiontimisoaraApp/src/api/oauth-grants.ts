import { supabase } from '@/lib/supabase'

export const ASSISTANTS_LOAD_ERROR = 'Nu am putut încărca asistenții conectați. Încearcă din nou.'
export const ASSISTANT_DISCONNECT_ERROR = 'Nu am putut deconecta asistentul. Încearcă din nou.'

export type ConnectedAssistant = {
  clientId: string
  name: string
  host: string | null
  connectedAt: string
}

function hostOf(value: string | null | undefined): string | null {
  if (!value) return null
  try {
    return new URL(value).host || null
  } catch {
    return null
  }
}

export async function listConnectedAssistants(): Promise<ConnectedAssistant[]> {
  const { data, error } = await supabase.auth.oauth.listGrants()
  if (error || !data) throw new Error(ASSISTANTS_LOAD_ERROR)
  return data
    .map((grant) => ({
      clientId: grant.client.id,
      name: grant.client.name?.trim() || 'Asistent AI',
      host: hostOf(grant.client.uri),
      connectedAt: grant.granted_at,
    }))
    .sort((a, b) => b.connectedAt.localeCompare(a.connectedAt))
}

export async function disconnectAssistant(clientId: string): Promise<void> {
  const { error } = await supabase.auth.oauth.revokeGrant({ clientId })
  if (error) throw new Error(ASSISTANT_DISCONNECT_ERROR)
}

export async function assistantInboxAccess(
  { clientId, connectedAt }: ConnectedAssistant,
  enabled?: boolean,
): Promise<boolean> {
  const args = { p_client_id: clientId, p_granted_at: connectedAt }
  const { data, error } =
    enabled === undefined
      ? await supabase.rpc('mcp_inbox_access', args)
      : await supabase.rpc('set_mcp_inbox_access', { ...args, p_enabled: enabled })
  if (error || typeof data !== 'boolean' || (enabled !== undefined && enabled !== data))
    throw new Error('Nu am putut confirma accesul la notificări.')
  return data
}

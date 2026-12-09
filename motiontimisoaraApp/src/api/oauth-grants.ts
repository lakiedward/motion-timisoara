import { supabase } from '@/lib/supabase'

// AI assistants (Claude, ChatGPT …) the signed-in user connected through the
// OAuth consent page. Disconnecting revokes the grant: Supabase deletes the
// assistant's sessions and refresh tokens, and the MCP function refuses its
// next request because it checks the session on every call.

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

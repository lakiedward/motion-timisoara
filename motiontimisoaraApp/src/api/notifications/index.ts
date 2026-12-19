import { queryClient } from '@/lib/query'
import { supabase } from '@/lib/supabase'
import {
  getPushPreferences,
  getPushSession,
  isWebPushEnabled,
  registerPushDevice,
  revokePushDevice,
  setPushEnabled,
} from './backend'
import { createPushCoordinator } from './coordinator'
import {
  MotionPush,
  clearNativePush,
  readPushState,
  requestPushPermission,
  supportsNativePush,
  writePushState,
} from './native'
import { pushSessionId } from './types'
import {
  clearWebPush,
  configureWebPush,
  requestWebPushPermission,
  supportsWebPush,
  webPushPermission,
} from './web'

export {
  needsHomeScreenForPush,
  promptWebPushPermission,
  supportsWebPush,
  webPushPermissionGranted,
} from './web'

export { isWebPushEnabled }

export function supportsPush() {
  return supportsNativePush() || supportsWebPush()
}

const web = !supportsNativePush()

export const pushNotifications = createPushCoordinator({
  session: getPushSession,
  preferences: async (session) => {
    if (web && !(await isWebPushEnabled())) return { enabled: false }
    return queryClient.fetchQuery({
      queryKey: ['push-preferences', session.userId, session.sessionId],
      queryFn: () => getPushPreferences(session),
      staleTime: 0,
      retry: false,
      networkMode: 'always',
    })
  },
  setEnabled: async (session, enabled) => {
    if (web && enabled && !(await isWebPushEnabled())) throw new Error('Web push unavailable')
    const result = await setPushEnabled(session, enabled)
    queryClient.setQueryData(['push-preferences', session.userId, session.sessionId], result)
    return result
  },
  register: (session, device, explicit) =>
    registerPushDevice(session, device, web ? (explicit ? 'web-inbox-v1' : 'web') : 'android'),
  revoke: revokePushDevice,
  configure: async (input) => {
    if (!web) return MotionPush.configure(input)
    if (!(await isWebPushEnabled())) throw new Error('Web push unavailable')
    return configureWebPush(input)
  },
  clear: web ? clearWebPush : clearNativePush,
  permission: async () => (web ? webPushPermission() : (await MotionPush.status()).permission),
  requestPermission: async () => {
    if (!web) return requestPushPermission()
    if (!(await isWebPushEnabled())) throw new Error('Web push unavailable')
    return requestWebPushPermission()
  },
  read: readPushState,
  write: writePushState,
  uuid: () => crypto.randomUUID(),
})

export async function clearPushBeforeSignOut() {
  if (supportsPush()) await pushNotifications.clearForSignOut()
}

async function isPushProfile(userId: string) {
  const { data, error } = await supabase.rpc('my_profile')
  if (error || !data) return false
  return data.some(
    (profile) =>
      profile.id === userId &&
      (profile.role === 'PARENT' || (web && supportsWebPush())) &&
      profile.enabled,
  )
}

export async function authenticateWithPushIsolation<T extends { error: unknown }>(
  work: () => Promise<T>,
) {
  if (!supportsPush()) return work()
  const resume = await pushNotifications.pauseForAuthentication()
  try {
    const result = await work()
    if (result.error) await resume()
    else {
      const { data, error } = await supabase.auth.getSession()
      if (!error && data.session && (await isPushProfile(data.session.user.id)))
        await pushNotifications.restore(data.session.user.id)
      else await pushNotifications.clearForSignOut()
    }
    return result
  } catch (error) {
    await resume()
    throw error
  }
}

export function observePushAuth() {
  const { data } = supabase.auth.onAuthStateChange((event, session) => {
    if (event === 'INITIAL_SESSION') return
    pushNotifications.authChanged(
      session?.user.id ?? null,
      session ? pushSessionId(session.access_token) : null,
    )
  })
  return () => data.subscription.unsubscribe()
}

import { expect, it, vi } from 'vitest'
import { pushNotifications } from './index'

const m = vi.hoisted(() => ({
  availability: vi.fn(),
  subscribe: vi.fn(),
  set: vi.fn(),
  request: vi.fn(),
  clear: vi.fn(),
  register: vi.fn(),
}))
vi.mock('./backend', () => ({
  getPushSession: async () => ({ userId: 'a', sessionId: 's', accessToken: 'test' }),
  getPushPreferences: async () => ({ enabled: true }),
  isWebPushEnabled: m.availability,
  setPushEnabled: m.set,
  registerPushDevice: m.register,
  revokePushDevice: async () => undefined,
}))
vi.mock('./native', () => ({
  supportsNativePush: () => false,
  readPushState: async () => ({
    binding: { userId: 'a', sessionId: 's', bindingId: 'b' },
    pendingDisableUserId: null,
  }),
  writePushState: async () => undefined,
}))
vi.mock('./web', () => ({
  supportsWebPush: () => true,
  clearWebPush: m.clear,
  requestWebPushPermission: m.request,
  webPushPermission: async () => 'granted',
  configureWebPush: async () => {
    const subscription = null
    if (!subscription) m.subscribe()
    throw new Error('unexpected subscription')
  },
}))

it.each(['closed', 'offline', 'closed-before-configure'])(
  'avoids a new browser subscription on restore: %s',
  async (mode) => {
    vi.clearAllMocks()
    m.clear.mockResolvedValue(undefined)
    m.availability.mockReset().mockResolvedValue(false)
    if (mode === 'offline') m.availability.mockRejectedValueOnce(new Error('offline'))
    if (mode === 'closed-before-configure') m.availability.mockResolvedValueOnce(true)
    await pushNotifications.restore('a')
    expect(m.availability).toHaveBeenCalledTimes(mode === 'closed-before-configure' ? 2 : 1)
    expect(m.clear).toHaveBeenCalled()
    await pushNotifications.enable('a')
    expect(m.subscribe).not.toHaveBeenCalled()
    expect(m.register).not.toHaveBeenCalled()
    expect(m.request).not.toHaveBeenCalled()
    expect(m.set).not.toHaveBeenCalled()
  },
)

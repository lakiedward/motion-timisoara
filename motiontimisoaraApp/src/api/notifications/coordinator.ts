import { parsePushPayload } from './payload'
import {
  EMPTY_PUSH_STATE,
  PUSH_DISABLE_ERROR,
  PUSH_ERROR,
  type PushBinding,
  type PushPermission,
  type PushSession,
  type PushSnapshot,
  type PushStoredState,
} from './types'

interface PushDependencies {
  session(userId: string): Promise<PushSession>
  preferences(session: PushSession): Promise<{ enabled: boolean }>
  setEnabled(session: PushSession, enabled: boolean): Promise<unknown>
  register(
    session: PushSession,
    device: { bindingId: string; installationId: string; token: string },
    explicitConsent?: boolean,
  ): Promise<void>
  revoke(session: PushSession, bindingId: string): Promise<void>
  configure(input: {
    bindingId: string
  }): Promise<{ bindingId: string; installationId: string; token: string }>
  clear(): Promise<void>
  permission(): Promise<PushPermission>
  requestPermission(): Promise<PushPermission>
  read(): Promise<PushStoredState>
  write(state: PushStoredState): Promise<void>
  uuid(): string
}

export function createPushCoordinator(deps: PushDependencies) {
  let snapshot: PushSnapshot = {
    status: 'loading',
    busy: false,
    error: null,
    pendingDisable: false,
  }
  let version = 0
  let session: PushSession | null = null
  let binding: PushBinding | null = null
  let configuring: { session: PushSession; bindingId: string; version: number } | null = null
  let registeredToken: string | null = null
  let userId: string | null = null
  let queue = Promise.resolve()
  let restoring: { userId: string; version: number; promise: Promise<void> } | null = null
  const listeners = new Set<() => void>()
  const consumed = new Set<string>()
  // A failed storage write can leave a valid-looking old binding on disk.
  const pendingDisables = new Set<string>()

  function publish(next: Partial<PushSnapshot>) {
    snapshot = { ...snapshot, ...next }
    listeners.forEach((listener) => listener())
  }

  function serialize(work: () => Promise<void>) {
    const next = queue.then(work)
    queue = next.catch(() => undefined)
    return next
  }

  function current(expected: number) {
    return expected === version
  }

  function assertCurrent(expected: number) {
    if (!current(expected)) throw new Error('Push operation superseded')
  }

  async function storeBinding(next: PushBinding | null, expected: number) {
    const stored = await deps.read()
    assertCurrent(expected)
    await deps.write({ ...stored, binding: next })
    assertCurrent(expected)
    binding = next
  }

  async function configure(
    active: PushSession,
    bindingId: string,
    expected: number,
    explicitConsent = false,
  ) {
    configuring = { session: active, bindingId, version: expected }
    const device = await deps.configure({ bindingId })
    assertCurrent(expected)
    if (device.bindingId !== bindingId || !device.token || !device.installationId)
      throw new Error('Push registration mismatch')
    await deps.register(active, device, explicitConsent)
    assertCurrent(expected)
    registeredToken = device.token
    await storeBinding({ userId: active.userId, sessionId: active.sessionId, bindingId }, expected)
    configuring = null
    publish({ status: 'enabled', busy: false, error: null, pendingDisable: false })
  }

  async function fail(expected: number, disable = false) {
    if (configuring?.version === expected) {
      const target = configuring
      configuring = null
      void revokeDevice(target.session, target.bindingId).catch(() => undefined)
      const stored = await deps.read().catch(() => EMPTY_PUSH_STATE)
      if (current(expected) && stored.binding?.bindingId === target.bindingId)
        await deps.write({ ...stored, binding: null }).catch(() => undefined)
    }
    let cleared = true
    await deps.clear().catch(() => {
      cleared = false
    })
    if (!current(expected)) return
    binding = null
    publish({
      status: 'error',
      busy: false,
      error: disable
        ? cleared
          ? PUSH_DISABLE_ERROR
          : 'Nu am putut opri notificările pe acest telefon. Reîncearcă dezactivarea.'
        : PUSH_ERROR,
      pendingDisable: disable,
    })
  }

  // Never persist access tokens. A new login must not replace the identity
  // used to revoke an earlier browser binding while this page is offline.
  const pendingRevocations = new Map<string, PushSession>()
  const revoking = new Map<string, Promise<void>>()
  function revokeDevice(active: PushSession, id: string) {
    const running = revoking.get(id)
    if (running) return running
    pendingRevocations.set(id, active)
    const request = deps
      .revoke(active, id)
      .then(() => {
        pendingRevocations.delete(id)
      })
      .finally(() => {
        revoking.delete(id)
      })
    revoking.set(id, request)
    return request
  }

  function retryRevocations(exclude?: string) {
    for (const [id, original] of pendingRevocations) {
      if (id !== exclude) void revokeDevice(original, id).catch(() => undefined)
    }
  }

  async function revokeSavedDevice(active: PushSession, expected: number) {
    const saved = (await deps.read()).binding
    assertCurrent(expected)
    if (!saved || saved.userId !== active.userId || saved.sessionId !== active.sessionId) return
    await storeBinding({ ...saved, revokePending: true }, expected)
    binding = null
    await Promise.all([deps.clear(), revokeDevice(active, saved.bindingId)])
    assertCurrent(expected)
    await storeBinding(null, expected)
  }

  function restore(nextUserId: string) {
    if (userId && userId !== nextUserId) revokeBindings()
    if (restoring?.userId === nextUserId && restoring.version === version) return restoring.promise
    const expected = ++version
    userId = nextUserId
    session = null
    binding = null
    registeredToken = null
    publish({ status: 'loading', busy: false, error: null })
    const promise = serialize(async () => {
      try {
        assertCurrent(expected)
        const active = await deps.session(nextUserId)
        assertCurrent(expected)
        session = active
        if (active.userId !== nextUserId) throw new Error('Push session mismatch')
        const stored = pendingDisables.has(nextUserId)
          ? { binding: null, pendingDisableUserId: nextUserId }
          : await deps.read()
        assertCurrent(expected)
        if (stored.pendingDisableUserId === nextUserId) {
          pendingDisables.add(nextUserId)
          const cleanup = localAttempt(() => deps.clear())
          await deps.setEnabled(active, false)
          if (!(await cleanup)) throw new Error('Pending push cleanup')
          assertCurrent(expected)
          await deps.write({ ...EMPTY_PUSH_STATE })
          assertCurrent(expected)
          pendingDisables.delete(nextUserId)
          publish({ status: 'disabled', busy: false, error: null, pendingDisable: false })
          return
        }
        const sameSession =
          stored.binding?.userId === active.userId && stored.binding.sessionId === active.sessionId
        retryRevocations(sameSession ? stored.binding?.bindingId : undefined)
        if (!sameSession) {
          await deps.clear()
          assertCurrent(expected)
          await storeBinding(null, expected)
        }
        const permission = await deps.permission()
        assertCurrent(expected)
        if (sameSession && (permission !== 'granted' || stored.binding?.revokePending)) {
          await revokeSavedDevice(active, expected)
          publish({
            status: permission === 'denied' ? 'denied' : 'disabled',
            busy: false,
            error: null,
            pendingDisable: false,
          })
          return
        }
        const preference = await deps.preferences(active)
        assertCurrent(expected)
        if (!preference.enabled || permission !== 'granted' || !sameSession || !stored.binding) {
          await deps.clear()
          assertCurrent(expected)
          await storeBinding(null, expected)
          publish({
            status: permission === 'denied' ? 'denied' : 'disabled',
            busy: false,
            error: null,
            pendingDisable: false,
          })
          return
        }
        await configure(active, stored.binding.bindingId, expected)
      } catch {
        const stored = await deps.read().catch(() => EMPTY_PUSH_STATE)
        await fail(
          expected,
          pendingDisables.has(nextUserId) || stored.pendingDisableUserId === nextUserId,
        )
      }
    })
    restoring = { userId: nextUserId, version: expected, promise }
    void promise.finally(() => {
      if (restoring?.promise === promise) restoring = null
    })
    return promise
  }

  // Unsupported browsers can still have an outstanding account-wide opt-out.
  async function retryPendingDisable(id: string) {
    if (userId !== id) {
      // Reset the visible state before reading storage. Keep other accounts' pending stops.
      ++version
      revokeBindings()
      userId = id
      session = null
      binding = null
      registeredToken = null
      consumed.clear()
      publish({ status: 'disabled', busy: false, error: null, pendingDisable: false })
    }
    const expected = version
    if (!pendingDisables.has(id)) {
      const stored = await deps.read().catch(() => null)
      if (!current(expected) || stored?.pendingDisableUserId !== id) return
      pendingDisables.add(id)
    }
    if (userId === id && snapshot.busy) return
    await restore(id)
  }

  function enable(nextUserId: string) {
    if (pendingDisables.has(nextUserId)) return restore(nextUserId)
    const expected = ++version
    userId = nextUserId
    binding = null
    publish({ busy: true, error: null })
    return serialize(async () => {
      try {
        assertCurrent(expected)
        const active = await deps.session(nextUserId)
        assertCurrent(expected)
        session = active
        const permission = await deps.requestPermission()
        assertCurrent(expected)
        if (permission !== 'granted') {
          await revokeSavedDevice(active, expected)
          await deps.clear()
          assertCurrent(expected)
          await storeBinding(null, expected)
          publish({ status: 'denied', busy: false, error: null, pendingDisable: false })
          return
        }
        await deps.setEnabled(active, true)
        assertCurrent(expected)
        const stored = await deps.read()
        assertCurrent(expected)
        await deps.write({ ...stored, binding: null, pendingDisableUserId: null })
        assertCurrent(expected)
        await configure(active, deps.uuid(), expected, true)
      } catch {
        await fail(expected)
      }
    })
  }

  // Start immediately, including when a platform adapter throws synchronously.
  async function localAttempt(action: () => Promise<void>) {
    try {
      await action()
      return true
    } catch {
      return false
    }
  }

  function disable(nextUserId: string) {
    pendingDisables.add(nextUserId)
    const expected = ++version
    userId = nextUserId
    revokeBindings()
    binding = null
    publish({ status: 'disabled', busy: true, error: null, pendingDisable: true })
    const local = Promise.all([
      localAttempt(() => deps.write({ binding: null, pendingDisableUserId: nextUserId })),
      localAttempt(() => deps.clear()),
    ])
    return serialize(async () => {
      try {
        assertCurrent(expected)
        const active = await deps.session(nextUserId)
        assertCurrent(expected)
        if (active.userId !== nextUserId) throw new Error('Push session mismatch')
        session = active
        await deps.setEnabled(active, false)
        if (!(await local).every(Boolean)) throw new Error('Pending push cleanup')
        assertCurrent(expected)
        await deps.write({ ...EMPTY_PUSH_STATE })
        assertCurrent(expected)
        pendingDisables.delete(nextUserId)
        publish({ status: 'disabled', busy: false, error: null, pendingDisable: false })
      } catch {
        if (current(expected)) await fail(expected, true)
      }
    })
  }

  async function clearForSignOut() {
    ++version
    revokeBindings()
    userId = null
    session = null
    binding = null
    consumed.clear()
    publish({ status: 'disabled', busy: false, error: null, pendingDisable: false })
    const clearing = deps.clear()
    void serialize(async () => {
      const stored = await deps.read()
      await deps.write({ ...stored, binding: null })
    }).catch(() => undefined)
    await clearing
  }

  function revokeBindings() {
    const targets = new Map<string, PushSession>()
    if (session && binding) targets.set(binding.bindingId, session)
    if (configuring) targets.set(configuring.bindingId, configuring.session)
    configuring = null
    for (const [bindingId, active] of targets)
      void revokeDevice(active, bindingId).catch(() => undefined)
  }

  async function pauseForAuthentication() {
    const previousUserId = userId
    ++version
    // Keep the old session available for revocation on authChanged. Loading
    // prevents payload consumption while failed credentials can still resume.
    publish({ status: 'loading', busy: false, error: null, pendingDisable: false })
    await deps.clear()
    return async () => {
      if (previousUserId) await restore(previousUserId)
      else publish({ status: 'disabled', busy: false })
    }
  }

  async function refreshToken(token: string) {
    const expected = version
    const previousBinding = binding
    if (!previousBinding || snapshot.status !== 'enabled' || token === registeredToken) return
    await serialize(async () => {
      try {
        if (
          !current(expected) ||
          binding?.bindingId !== previousBinding.bindingId ||
          token === registeredToken
        )
          return
        const active = await deps.session(previousBinding.userId)
        assertCurrent(expected)
        if (active.sessionId !== previousBinding.sessionId) {
          await clearForSignOut()
          return
        }
        const preference = await deps.preferences(active)
        assertCurrent(expected)
        if (!preference.enabled) {
          await deps.clear()
          assertCurrent(expected)
          await storeBinding(null, expected)
          publish({ status: 'disabled', error: null, busy: false })
          return
        }
        const device = await deps.configure({ bindingId: previousBinding.bindingId })
        assertCurrent(expected)
        if (token !== device.token) return
        await deps.register(active, device)
        assertCurrent(expected)
        registeredToken = device.token
        session = active
      } catch {
        await fail(expected)
      }
    })
  }

  function authorizedPayload(value: unknown) {
    const payload = parsePushPayload(value)
    if (!payload || !binding || !session || snapshot.status !== 'enabled') return null
    return payload.bindingId === binding.bindingId &&
      binding.userId === session.userId &&
      binding.sessionId === session.sessionId
      ? payload
      : null
  }

  function consume(value: unknown) {
    const payload = authorizedPayload(value)
    if (!payload) return null
    const key = `${payload.bindingId}:${payload.eventId}`
    if (consumed.has(key)) return null
    consumed.add(key)
    if (consumed.size > 100) consumed.delete(consumed.values().next().value!)
    return payload
  }

  function authChanged(nextUserId: string | null, sessionId: string | null) {
    if ((userId && userId !== nextUserId) || (session && session.sessionId !== sessionId))
      void clearForSignOut().catch(() => undefined)
  }

  return {
    restore,
    enable,
    disable,
    clearForSignOut,
    pauseForAuthentication,
    retryRevocations,
    retryPendingDisable,
    refreshToken,
    consume,
    authorizedPayload,
    authChanged,
    getSnapshot: () => snapshot,
    subscribe(listener: () => void) {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
  }
}

import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

import { AttendanceError } from '@/api/attendance'
import { AttendanceQueue, type ScanEntry } from '../attendance-queue'

const occurrenceId = '00000000-0000-4000-8000-000000000001'
const tokenOf = (letter: string) => letter.repeat(32)
const confirmed = (capturedAt = new Date().toISOString()): ScanEntry => ({
  id: crypto.randomUUID(),
  occurrenceId,
  label: 'Înot',
  capturedAt,
  state: 'confirmed',
  message: 'Ana Fictivă · Prezent confirmat',
})
const pause = () => new Promise((done) => setTimeout(done, 2))

function twoTabs(entries: ScanEntry[], slow = false) {
  let value = JSON.stringify({ version: 1, entries })
  const saving = vi.fn()
  const storage = {
    get: async () => {
      if (slow) await pause()
      return value
    },
    set: async (next: string) => {
      if (next.includes('Prezent confirmat')) saving()
      if (slow) await pause()
      value = next
    },
  }
  const send = vi.fn().mockRejectedValue(new AttendanceError('Offline', true))
  const tab = () => new AttendanceQueue('coach', storage, send, vi.fn())
  return {
    first: tab(),
    second: tab(),
    send,
    saving,
    stored: (): ScanEntry[] => JSON.parse(value).entries,
    write: (next: string) => (value = next),
    raw: () => value,
  }
}
const states = (entries: ScanEntry[]) => entries.map((entry) => entry.state)

function stubLocks() {
  const tails = new Map<string, Promise<unknown>>()
  const request = vi.fn((name: string, work: () => Promise<unknown>) => {
    const run = (tails.get(name) ?? Promise.resolve()).then(work)
    tails.set(
      name,
      run.catch(() => undefined),
    )
    return run
  })
  vi.stubGlobal('navigator', { ...navigator, locks: { request } })
  return request
}

beforeEach(() => void stubLocks())
afterEach(() => {
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

describe('two tabs on the same saved list', () => {
  test('signing out in one keeps the scan the other could not send', async () => {
    const tabs = twoTabs([confirmed()])
    await Promise.all([tabs.first.load(), tabs.second.load()])
    await tabs.first.enqueue(occurrenceId, 'Înot', tokenOf('a'))
    await tabs.second.leave()
    expect(tabs.stored()).toMatchObject([{ state: 'pending', token: tokenOf('a') }])
    expect(states(tabs.second.getSnapshot().entries)).toEqual(['pending'])
  })

  test('midnight in one keeps the scan the other could not send', async () => {
    const tabs = twoTabs([confirmed()])
    await Promise.all([tabs.first.load(), tabs.second.load()])
    await tabs.first.enqueue(occurrenceId, 'Înot', tokenOf('a'))
    vi.useFakeTimers({ toFake: ['Date'], now: Date.now() + 86_400_000 })
    await tabs.second.retry()
    expect(tabs.stored()).toMatchObject([{ state: 'pending', token: tokenOf('a') }])
  })

  test.each([true, false])('new scans from both are kept, with locks: %s', async (locks) => {
    if (!locks) vi.stubGlobal('navigator', { onLine: true })
    const tabs = twoTabs([confirmed()], locks)
    await Promise.all([tabs.first.load(), tabs.second.load()])
    const saving = tabs.first.enqueue(occurrenceId, 'Înot', tokenOf('a'))
    if (!locks) await saving
    await Promise.all([saving, tabs.second.enqueue(occurrenceId, 'Înot', tokenOf('b'))])
    expect(tabs.stored()).toHaveLength(3)
    expect(tabs.stored().flatMap((entry) => entry.token ?? [])).toEqual([
      tokenOf('a'),
      tokenOf('b'),
    ])
  })

  test('a scan settled by one is not reopened or renamed by the other', async () => {
    const tabs = twoTabs([])
    await tabs.first.enqueue(occurrenceId, 'Înot', tokenOf('a'))
    await tabs.second.load()
    tabs.send.mockResolvedValueOnce({ success: true, outcome: 'recorded', childName: 'Ana' })
    tabs.first.activate()
    await vi.waitFor(() => expect(states(tabs.stored())).toEqual(['confirmed']))
    tabs.send.mockRejectedValueOnce(new AttendanceError('Nu este înscris', false, 'NOT_ENROLLED'))
    tabs.second.activate()
    await vi.waitFor(() => expect(tabs.send).toHaveBeenCalledTimes(2))
    await vi.waitFor(() => expect(tabs.second.getSnapshot().syncing).toBe(false))
    expect(tabs.stored()).toMatchObject([
      { state: 'confirmed', message: 'Ana · Prezent confirmat' },
    ])
  })

  test('signing out while a confirmation is being saved still removes the name', async () => {
    const tabs = twoTabs([], true)
    await tabs.first.enqueue(occurrenceId, 'Înot', tokenOf('a'))
    const answer = { success: true, outcome: 'recorded', childName: 'Ana Fictivă' }
    tabs.send.mockResolvedValueOnce(answer)
    tabs.saving.mockImplementationOnce(() => {
      tabs.first.deactivate()
      void tabs.first.leave()
    })
    tabs.first.activate()
    await vi.waitFor(() => expect(tabs.saving).toHaveBeenCalled())
    await vi.waitFor(() => expect(tabs.stored()).toEqual([]))
    expect(tabs.first.getSnapshot().entries).toEqual([])
  })

  test('a list that can no longer be read is left untouched', async () => {
    const tabs = twoTabs([confirmed()])
    await tabs.first.load()
    tabs.write('{"version":2}')
    await tabs.first.leave()
    await expect(tabs.first.enqueue(occurrenceId, 'Înot', tokenOf('a'))).rejects.toThrow()
    expect(tabs.raw()).toBe('{"version":2}')
    expect(tabs.first.getSnapshot().entries).toEqual([])
  })
})

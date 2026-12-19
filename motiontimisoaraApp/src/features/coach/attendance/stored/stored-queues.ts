import { Preferences } from '@capacitor/preferences'
import { recordAttendance } from '@/api/attendance'
import { AttendanceQueue } from '../attendance-queue'

const KEY_PREFIX = 'motion.attendance.v1.'
const queues = new Map<string, AttendanceQueue>()
const confirmedListeners = new Set<(occurrenceId: string) => void>()

export function onScanConfirmed(listener: (occurrenceId: string) => void) {
  confirmedListeners.add(listener)
  return () => {
    confirmedListeners.delete(listener)
  }
}

export function queueFor(userId: string) {
  const existing = queues.get(userId)
  if (existing) return existing
  const key = KEY_PREFIX + userId
  const created = new AttendanceQueue(
    userId,
    {
      get: async () => (await Preferences.get({ key })).value,
      set: async (value) => {
        await Preferences.set({ key, value })
      },
    },
    recordAttendance,
    (occurrenceId) => confirmedListeners.forEach((listener) => listener(occurrenceId)),
  )
  queues.set(userId, created)
  return created
}

async function savedAccounts() {
  const { keys } = await Preferences.keys()
  const saved = keys
    .filter((key) => key.startsWith(KEY_PREFIX))
    .map((key) => key.slice(KEY_PREFIX.length))
  return [...new Set([...queues.keys(), ...saved])]
}

export async function cleanSavedScans() {
  await Promise.all((await savedAccounts()).map((id) => queueFor(id).clean()))
}

export async function leaveOtherAccounts(currentId: string | null) {
  const others = (await savedAccounts()).filter((id) => id !== currentId)
  await Promise.all(others.map((id) => queueFor(id).leave()))
}

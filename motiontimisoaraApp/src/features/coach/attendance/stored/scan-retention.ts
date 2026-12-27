import { bucharestDate } from '@/lib/course-packages/package-days'
import type { ScanEntry } from '../attendance-queue'

export const REJECTED_SCAN_DAYS = 30
const DAY_MS = 86_400_000

export function keptScans(entries: ScanEntry[], now = new Date()) {
  return entries.filter((entry) => {
    if (entry.state === 'pending') return true
    if (entry.state === 'rejected')
      return now.getTime() - Date.parse(entry.capturedAt) < REJECTED_SCAN_DAYS * DAY_MS
    return bucharestDate(new Date(entry.confirmedAt ?? entry.capturedAt)) === bucharestDate(now)
  })
}

export const keptAfterLeaving = (entries: ScanEntry[], now = new Date()) =>
  keptScans(entries, now).filter((entry) => entry.state !== 'confirmed')

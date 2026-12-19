export async function withScanLock<T>(actorId: string, work: () => Promise<T>): Promise<T> {
  if (!navigator.locks) return work()
  return await navigator.locks.request(`motion.attendance.${actorId}`, work)
}

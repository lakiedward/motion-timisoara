import { useEffect, useMemo, useRef, type ReactNode } from 'react'
import { App } from '@capacitor/app'
import { useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import { useAuth } from '@/lib/auth-context'
import { AttendanceContext } from './attendance-context'
import { leaveOtherAccounts, onScanConfirmed, queueFor } from './stored/stored-queues'

const UNSENT_AFTER_SIGN_OUT =
  'Ai scanări de prezență netrimise. Rămân pe acest dispozitiv și se trimit când intri din nou în acest cont, cu internet.'

export function AttendanceProvider({ children }: { children: ReactNode }) {
  const { user, loading, profileError } = useAuth()
  const qc = useQueryClient()
  const coachId = user?.role === 'COACH' ? user.id : null
  const queue = useMemo(() => (coachId ? queueFor(coachId) : null), [coachId])
  const lastCoachId = useRef<string | null>(null)

  useEffect(
    () =>
      onScanConfirmed((occurrenceId) => {
        void qc.invalidateQueries({ queryKey: ['roster', occurrenceId] })
        void qc.invalidateQueries({ queryKey: ['coach-sessions'] })
      }),
    [qc],
  )

  useEffect(() => {
    if (!queue) return
    queue.activate()
    const retry = () => {
      void queue.retry()
    }
    window.addEventListener('online', retry)
    const timer = window.setInterval(retry, 30_000)
    const listener = App.addListener('appStateChange', ({ isActive }) => {
      if (isActive) retry()
    })
    return () => {
      queue.deactivate()
      window.removeEventListener('online', retry)
      window.clearInterval(timer)
      void listener.then((handle) => handle.remove())
    }
  }, [queue])

  useEffect(() => {
    if (loading || profileError) return
    const left = lastCoachId.current
    lastCoachId.current = coachId
    if (
      left &&
      left !== coachId &&
      queueFor(left)
        .getSnapshot()
        .entries.some((entry) => entry.state === 'pending')
    )
      toast.info(UNSENT_AFTER_SIGN_OUT, { duration: 15_000 })
    void leaveOtherAccounts(coachId).catch(() => undefined)
  }, [coachId, loading, profileError])

  return <AttendanceContext.Provider value={queue}>{children}</AttendanceContext.Provider>
}

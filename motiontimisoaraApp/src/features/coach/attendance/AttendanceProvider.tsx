import { useEffect, useMemo, useRef, type ReactNode } from 'react'
import { App } from '@capacitor/app'
import { useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import { useAuth } from '@/lib/auth-context'
import { AttendanceContext } from './attendance-context'
import {
  cleanSavedScans,
  leaveOtherAccounts,
  onScanConfirmed,
  queueFor,
} from './stored/stored-queues'

const UNSENT_AFTER_SIGN_OUT =
  'Ai scanări de prezență netrimise. Rămân pe acest dispozitiv și se trimit când intri din nou în acest cont, cu internet.'

export function AttendanceProvider({ children }: { children: ReactNode }) {
  const { user, loading, profileError } = useAuth()
  const qc = useQueryClient()
  const coachId = user?.role === 'COACH' ? user.id : null
  const queue = useMemo(() => (coachId ? queueFor(coachId) : null), [coachId])
  const userId = user?.id ?? null
  const lastCoachId = useRef<string | null>(null)
  const currentUserId = useRef(userId)
  const unsentToast = useRef<string | number | null>(null)

  useEffect(() => {
    const clean = () => void cleanSavedScans().catch(() => undefined)
    clean()
    const listener = App.addListener('appStateChange', ({ isActive }) => {
      if (isActive) clean()
    })
    return () => void listener.then((handle) => handle.remove())
  }, [])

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
    currentUserId.current = userId
    if (userId && unsentToast.current !== null) {
      toast.dismiss(unsentToast.current)
      unsentToast.current = null
    }
    const sayUnsent = () => {
      if (!left || currentUserId.current) return
      if (
        queueFor(left)
          .getSnapshot()
          .entries.some((entry) => entry.state === 'pending')
      )
        unsentToast.current = toast.info(UNSENT_AFTER_SIGN_OUT, { duration: 15_000 })
    }
    void leaveOtherAccounts(coachId).then(sayUnsent, sayUnsent)
  }, [coachId, userId, loading, profileError])

  return <AttendanceContext.Provider value={queue}>{children}</AttendanceContext.Provider>
}

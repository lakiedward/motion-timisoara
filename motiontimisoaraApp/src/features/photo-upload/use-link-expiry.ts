import { useCallback, useEffect, useState } from 'react'

const MAX_TIMEOUT = 2_147_483_647

function hasPassed(expiresAt: string | null): boolean {
  return !!expiresAt && new Date(expiresAt).getTime() <= Date.now()
}

export function useLinkExpiry(expiresAt: string | null): {
  expired: boolean
  stillValid: () => boolean
} {
  const [expired, setExpired] = useState(() => hasPassed(expiresAt))

  const stillValid = useCallback(() => {
    if (!hasPassed(expiresAt)) return true
    setExpired(true)
    return false
  }, [expiresAt])

  useEffect(() => {
    if (!expiresAt || expired) return
    const left = new Date(expiresAt).getTime() - Date.now()
    const timer = window.setTimeout(stillValid, Math.min(Math.max(left, 0), MAX_TIMEOUT))
    const recheck = () => void stillValid()
    document.addEventListener('visibilitychange', recheck)
    window.addEventListener('focus', recheck)
    return () => {
      window.clearTimeout(timer)
      document.removeEventListener('visibilitychange', recheck)
      window.removeEventListener('focus', recheck)
    }
  }, [expiresAt, expired, stillValid])

  return { expired, stillValid }
}

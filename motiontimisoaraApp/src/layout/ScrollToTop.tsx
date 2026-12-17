import { useEffect, useRef } from 'react'
import { useLocation, useNavigationType } from 'react-router-dom'

const HASH_RETRIES = 20
const HASH_RETRY_MS = 50

function scrollToAnchor(hash: string) {
  let id = hash.slice(1)
  try {
    id = decodeURIComponent(id)
  } catch {
    return undefined
  }
  let tries = 0
  let timer: number | undefined
  const attempt = () => {
    const target = document.getElementById(id)
    if (target) {
      target.scrollIntoView()
      return
    }
    tries += 1
    if (tries < HASH_RETRIES) timer = window.setTimeout(attempt, HASH_RETRY_MS)
  }
  attempt()
  return () => window.clearTimeout(timer)
}

export function ScrollToTop() {
  const { pathname, hash } = useLocation()
  const navigationType = useNavigationType()
  const previousPathname = useRef(pathname)
  const previousHash = useRef(hash)

  useEffect(() => {
    const samePath = previousPathname.current === pathname
    const sameHash = previousHash.current === hash
    previousPathname.current = pathname
    previousHash.current = hash
    if ((samePath && sameHash) || navigationType === 'POP') return
    if (hash) return scrollToAnchor(hash)
    if (!samePath) window.scrollTo(0, 0)
  }, [pathname, hash, navigationType])

  return null
}

import { useLayoutEffect, useRef, useState } from 'react'

import { cn } from '@/lib/utils'

export function ClampedReason({ text }: { text: string }) {
  const ref = useRef<HTMLSpanElement>(null)
  const [expanded, setExpanded] = useState(false)
  const [overflows, setOverflows] = useState(false)

  useLayoutEffect(() => {
    const el = ref.current
    if (!el || expanded) return
    const check = () => setOverflows(el.scrollHeight > el.clientHeight + 1)
    check()
    if (typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(check)
    observer.observe(el)
    return () => observer.disconnect()
  }, [text, expanded])

  return (
    <span className="flex flex-col items-start">
      <span ref={ref} className={cn('text-foreground break-words', !expanded && 'line-clamp-2')}>
        {text}
      </span>
      {(overflows || expanded) && (
        <button
          type="button"
          aria-expanded={expanded}
          onClick={() => setExpanded((value) => !value)}
          className="text-primary min-h-touch-target text-sm font-semibold lg:min-h-8"
        >
          {expanded ? 'Mai puțin' : 'Mai mult'}
        </button>
      )}
    </span>
  )
}

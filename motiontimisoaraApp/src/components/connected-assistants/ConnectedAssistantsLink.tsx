import type { MouseEvent } from 'react'
import { Bot } from 'lucide-react'

import { CONNECTED_ASSISTANTS_ID } from './section-id'

export default function ConnectedAssistantsLink() {
  const onClick = (event: MouseEvent<HTMLAnchorElement>) => {
    const section = document.getElementById(CONNECTED_ASSISTANTS_ID)
    if (!section) return
    event.preventDefault()
    section.scrollIntoView({ behavior: 'smooth', block: 'start' })
    section.focus({ preventScroll: true })
  }
  return (
    <a
      href={`#${CONNECTED_ASSISTANTS_ID}`}
      onClick={onClick}
      className="text-primary inline-flex min-h-touch-target items-center gap-2 text-sm font-semibold"
    >
      <Bot aria-hidden="true" className="size-4" /> Asistenți AI conectați
    </a>
  )
}

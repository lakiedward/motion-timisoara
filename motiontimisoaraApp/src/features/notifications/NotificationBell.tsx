import { Bell } from 'lucide-react'
import { Link } from 'react-router-dom'
import { inboxPath, useUnreadCount, type Recipient } from './inbox-query'

export function NotificationBell({ user }: { user: Recipient }) {
  const { data: count, isError } = useUnreadCount(user)
  const label = isError
    ? 'Notificări, număr indisponibil'
    : count
      ? 'Notificări, ' + count + (count === 1 ? ' necitită' : ' necitite')
      : 'Notificări'
  return (
    <Link
      to={inboxPath}
      aria-label={label}
      className="hover:bg-accent focus-visible:outline-ring relative grid size-touch-target shrink-0 place-items-center rounded-full focus-visible:outline-2"
    >
      <Bell className="size-5" aria-hidden="true" />
      {!isError && !!count && (
        <span
          aria-hidden="true"
          className="bg-primary text-primary-foreground absolute -right-0.5 top-0 min-w-5 rounded-full px-1 text-center text-xs leading-5 font-bold tabular-nums"
        >
          {count > 99 ? '99+' : count}
        </span>
      )}
    </Link>
  )
}

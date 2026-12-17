import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { ArrowLeft, Check, ChevronRight, Settings2 } from 'lucide-react'
import { Link } from 'react-router-dom'
import { roleHome } from '@/api/auth'
import { needsHomeScreenForPush, supportsWebPush } from '@/api/notifications'
import {
  listNotifications,
  markAllNotificationsRead,
  markNotificationRead,
} from '@/api/notifications/inbox'
import { Button } from '@/components/ui/button'
import { StatusView } from '@/components/ui/status-view'
import { useAuth } from '@/lib/auth-context'
import { inboxKey, useUnreadCount, type Recipient } from './inbox-query'
import { notificationDetails } from './notification-details'
import { PushSettingsCard, StopWebAlerts } from './PushSettingsCard'

const date = new Intl.DateTimeFormat('ro-RO', {
  day: 'numeric',
  month: 'short',
  hour: '2-digit',
  minute: '2-digit',
})
const pageSize = 8

export default function NotificationsPage() {
  const { user } = useAuth()
  return user ? <Inbox key={user.id + user.role} user={user} /> : null
}

function Inbox({ user }: { user: Recipient }) {
  const client = useQueryClient()
  const [offset, setOffset] = useState(0)
  const count = useUnreadCount(user)
  const key = inboxKey(user)
  const history = useQuery({
    queryKey: [...key, 'history', offset],
    queryFn: () => listNotifications(offset, pageSize + 1),
    refetchOnWindowFocus: true,
    refetchInterval: 60_000,
    staleTime: 0,
    retry: false,
  })
  const mark = useMutation({
    mutationFn: (id: string | null) =>
      id === null ? markAllNotificationsRead() : markNotificationRead(id),
    onSuccess: () => client.invalidateQueries({ queryKey: key }),
  })
  const rows = history.data ?? []
  return (
    <div className="mx-auto max-w-2xl space-y-3 px-4 py-4">
      <Link
        to={roleHome(user.role)}
        className="inline-flex min-h-touch-target items-center gap-2 text-sm"
      >
        <ArrowLeft aria-hidden="true" className="size-4" /> Înapoi la panou
      </Link>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="font-display text-2xl font-bold">Notificări</h1>
        {!!count.data && (
          <Button variant="outline" disabled={mark.isPending} onClick={() => mark.mutate(null)}>
            Marchează toate ca citite
          </Button>
        )}
      </div>
      <p className="text-muted-foreground text-sm" role="status">
        Ultimele 30 de zile
        {count.isError
          ? ' · Număr indisponibil'
          : count.data !== undefined &&
            ' · ' + count.data + (count.data === 1 ? ' necitită' : ' necitite')}
      </p>
      <a
        className="inline-flex min-h-touch-target items-center text-sm underline"
        href="/confidentialitate#opozitie-notificari"
        target="_blank"
        rel="noopener noreferrer"
      >
        Dreptul tău la opoziție față de păstrarea istoricului
      </a>
      <details className="rounded-xl border px-3">
        <summary className="flex min-h-touch-target cursor-pointer items-center gap-2 text-sm font-medium">
          <Settings2 className="size-4" aria-hidden="true" /> Setări de notificare
        </summary>
        <div className="pb-3 text-sm">
          {supportsWebPush() || needsHomeScreenForPush() ? (
            <PushSettingsCard />
          ) : (
            <StopWebAlerts checking={false} unsupported />
          )}
        </div>
      </details>
      {mark.isError && (
        <p className="text-destructive text-sm" role="alert">
          Nu am putut marca notificările ca citite. Încearcă din nou.
        </p>
      )}
      {history.isPending ? (
        <StatusView state="loading" rows={4} />
      ) : history.isError ? (
        <StatusView
          state="error"
          title="Nu am putut încărca notificările."
          onRetry={() => void history.refetch()}
          retrying={history.isFetching}
        />
      ) : !rows.length ? (
        <StatusView
          state="empty"
          title={offset ? 'Nu mai sunt notificări.' : 'Nu ai notificări în ultimele 30 de zile.'}
        />
      ) : (
        <ul aria-label="Istoric" className="bg-card divide-y rounded-xl border">
          {rows.slice(0, pageSize).map((item) => {
            const { title, path } = notificationDetails(user.role, item)
            const content = (
              <span className="min-w-0 flex-1">
                <span className={item.readAt ? 'text-sm' : 'text-sm font-bold'}>{title}</span>
                <span className="text-muted-foreground block text-xs">
                  <time dateTime={item.createdAt}>{date.format(new Date(item.createdAt))}</time>
                  {item.readAt ? ' · Citită' : ' · Necitită'}
                </span>
              </span>
            )
            return (
              <li key={item.id} className="flex items-center gap-2 px-3 py-1">
                {path ? (
                  <Link
                    className="hover:text-primary flex min-h-touch-target flex-1 items-center gap-2"
                    to={path}
                    onClick={() => {
                      if (!item.readAt && !mark.isPending) mark.mutate(item.id)
                    }}
                  >
                    {content}
                    <ChevronRight aria-hidden="true" className="size-4" />
                  </Link>
                ) : (
                  content
                )}
                {!item.readAt && (
                  <Button
                    size="icon"
                    variant="outline"
                    disabled={mark.isPending}
                    aria-label={'Marchează ca citită: ' + title}
                    onClick={() => mark.mutate(item.id)}
                  >
                    <Check aria-hidden="true" />
                  </Button>
                )}
              </li>
            )
          })}
        </ul>
      )}
      {(offset > 0 || rows.length > pageSize) && (
        <div className="flex justify-between gap-2">
          <Button variant="outline" disabled={!offset} onClick={() => setOffset(offset - pageSize)}>
            Mai noi
          </Button>
          <Button
            variant="outline"
            disabled={rows.length <= pageSize}
            onClick={() => setOffset(offset + pageSize)}
          >
            Mai vechi
          </Button>
        </div>
      )}
    </div>
  )
}

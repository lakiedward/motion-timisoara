import { useState } from 'react'
import { useInfiniteQuery } from '@tanstack/react-query'
import { Link } from 'react-router-dom'

import {
  ADMIN_AUDIT_PAGE_SIZE,
  ADMIN_AUDIT_QUERY_KEY,
  getAdminAuditLog,
  type AdminAuditCursor,
  type AdminAuditEntry,
} from '@/api/audit/admin-audit'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { SelectMenu } from '@/components/ui/select-menu'
import { StatusView } from '@/components/ui/status-view'
import {
  ENTITY_FILTER_OPTIONS,
  actionLabel,
  actorLabel,
  cancellationLine,
  entityLabel,
  entityLink,
  formatAuditTime,
  paymentLine,
} from './audit-labels'
import { fieldList } from './audit-fields'

const TOUCH = 'h-touch-target min-h-touch-target lg:h-9 lg:min-h-9'

function AuditRow({ entry }: { entry: AdminAuditEntry }) {
  const link = entityLink(entry)
  const fields = fieldList(entry.columns)
  const payment = paymentLine(entry) ?? cancellationLine(entry)
  return (
    <li className="flex min-w-0 items-start gap-3 px-4 py-3">
      <div className="min-w-0 flex-1">
        <p className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <span className="text-foreground text-sm font-semibold break-words">
            {actionLabel(entry)}
          </span>
          {entry.source === 'owner' && <Badge variant="outline">Cerut de proprietar</Badge>}
        </p>
        <p className="text-muted-foreground text-xs break-words">
          <time dateTime={entry.createdAt}>{formatAuditTime(entry.createdAt)}</time>
          {' · '}
          {actorLabel(entry)}
          {' · '}
          {entityLabel(entry.entityType)}
        </p>
        {payment && <p className="text-muted-foreground text-xs tabular-nums">{payment}</p>}
        {fields && <p className="text-muted-foreground truncate text-xs">Câmpuri: {fields}</p>}
      </div>
      {link && (
        <Button asChild variant="ghost" size="sm" className={TOUCH}>
          <Link to={link} aria-label={`Deschide: ${actionLabel(entry)}`}>
            Deschide
          </Link>
        </Button>
      )}
    </li>
  )
}

export default function AdminAuditPage() {
  const [entityType, setEntityType] = useState('all')
  const filter = entityType === 'all' ? null : entityType

  const query = useInfiniteQuery({
    queryKey: [...ADMIN_AUDIT_QUERY_KEY, filter],
    queryFn: ({ pageParam }) => getAdminAuditLog({ before: pageParam, entityType: filter }),
    initialPageParam: null as AdminAuditCursor | null,
    getNextPageParam: (last) =>
      last.length === ADMIN_AUDIT_PAGE_SIZE
        ? { createdAt: last[last.length - 1].createdAt, id: last[last.length - 1].id }
        : undefined,
  })
  const entries = query.data?.pages.flat() ?? []

  return (
    <div className="min-w-0 space-y-4">
      <div className="flex flex-wrap items-center gap-3">
        <h1 className="font-display text-foreground mr-auto text-2xl font-bold">Jurnal</h1>
        <SelectMenu
          className="w-full sm:w-56"
          value={entityType}
          onValueChange={setEntityType}
          options={ENTITY_FILTER_OPTIONS}
          aria-label="Filtrează jurnalul după tip"
        />
      </div>
      <p className="text-muted-foreground text-sm">
        Acțiunile administratorilor și cererile proprietarilor de club de a fi verificați din nou,
        cele mai noi primele. Jurnalul nu poate fi modificat.
      </p>

      {query.isLoading ? (
        <StatusView state="loading" title="Se încarcă jurnalul" />
      ) : query.isError ? (
        <StatusView
          state="error"
          title="Nu am putut încărca jurnalul."
          onRetry={() => void query.refetch()}
        />
      ) : entries.length === 0 ? (
        <StatusView state="empty" title="Nicio acțiune înregistrată." />
      ) : (
        <>
          <ul className="bg-card divide-y rounded-xl border" aria-label="Acțiuni din jurnal">
            {entries.map((entry) => (
              <AuditRow key={entry.id} entry={entry} />
            ))}
          </ul>
          {query.hasNextPage && (
            <Button
              type="button"
              variant="outline"
              className={`${TOUCH} w-full sm:w-auto`}
              disabled={query.isFetchingNextPage}
              onClick={() => void query.fetchNextPage()}
            >
              {query.isFetchingNextPage ? 'Se încarcă…' : 'Mai vechi'}
            </Button>
          )}
        </>
      )}
    </div>
  )
}

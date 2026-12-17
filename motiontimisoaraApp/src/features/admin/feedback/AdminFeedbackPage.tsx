import { useEffect, useState } from 'react'
import { useInfiniteQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'

import {
  ADMIN_FEEDBACK_PAGE_SIZE,
  ADMIN_FEEDBACK_QUERY_KEY,
  deleteAdminFeedbackAnswer,
  getAdminFeedback,
  setAdminFeedbackHidden,
  type AdminFeedbackAnswer,
  type AdminFeedbackCursor,
} from '@/api/feedback/admin-feedback'
import { FilterSearch } from '@/components/catalog-filters/FilterSearch'
import { Button } from '@/components/ui/button'
import { ConfirmDialog } from '@/components/ui/confirm-dialog'
import { SelectMenu } from '@/components/ui/select-menu'
import { StatusView } from '@/components/ui/status-view'
import FeedbackRow from './FeedbackRow'
import { KIND_OPTIONS, VIEW_OPTIONS, feedbackFilters } from './feedback-labels'

const TOUCH = 'h-touch-target min-h-touch-target lg:h-9 lg:min-h-9'

export default function AdminFeedbackPage() {
  const qc = useQueryClient()
  const [kind, setKind] = useState('all')
  const [view, setView] = useState('all')
  const [search, setSearch] = useState('')
  const [query, setQuery] = useState('')
  const [target, setTarget] = useState<AdminFeedbackAnswer | null>(null)
  const [confirmOpen, setConfirmOpen] = useState(false)

  useEffect(() => {
    const timer = window.setTimeout(() => setQuery(search.trim()), 300)
    return () => window.clearTimeout(timer)
  }, [search])

  const filters = feedbackFilters(kind, view, query)
  const list = useInfiniteQuery({
    queryKey: [...ADMIN_FEEDBACK_QUERY_KEY, filters],
    queryFn: ({ pageParam }) => getAdminFeedback(filters, pageParam),
    initialPageParam: null as AdminFeedbackCursor | null,
    getNextPageParam: (last) =>
      last.length === ADMIN_FEEDBACK_PAGE_SIZE
        ? { createdAt: last[last.length - 1].createdAt, id: last[last.length - 1].id }
        : undefined,
  })
  const answers = list.data?.pages.flat() ?? []
  const refresh = () => void qc.invalidateQueries({ queryKey: ADMIN_FEEDBACK_QUERY_KEY })

  const hide = useMutation({
    mutationFn: (answer: AdminFeedbackAnswer) => setAdminFeedbackHidden(answer.id, !answer.hiddenAt),
    onSuccess: (_, answer) => {
      toast.success(answer.hiddenAt ? 'Părerea se vede din nou.' : 'Părerea a fost ascunsă.')
      refresh()
    },
    onError: (error) => toast.error(error.message),
  })
  const remove = useMutation({
    mutationFn: (answer: AdminFeedbackAnswer) => deleteAdminFeedbackAnswer(answer.id),
    onSuccess: () => {
      toast.success('Părerea a fost ștearsă.')
      setConfirmOpen(false)
      refresh()
    },
    onError: (error) => toast.error(error.message),
  })
  const filtered = kind !== 'all' || view !== 'all' || !!query

  return (
    <div className="min-w-0 space-y-4">
      <h1 className="font-display text-foreground text-2xl font-bold">Păreri</h1>
      <p className="text-muted-foreground text-sm">
        Părerile părinților despre tabere și cursuri, cele mai noi primele. Doar organizatorul și
        administratorii le văd. Ascunderea și ștergerea rămân în jurnal.
      </p>
      <div className="flex flex-wrap gap-2">
        <SelectMenu
          className="w-full sm:w-48"
          value={kind}
          onValueChange={setKind}
          options={KIND_OPTIONS}
          aria-label="Tipul ofertei"
        />
        <SelectMenu
          className="w-full sm:w-44"
          value={view}
          onValueChange={setView}
          options={VIEW_OPTIONS}
          aria-label="Ce păreri arăt"
        />
        <FilterSearch
          className="w-full sm:w-72"
          value={search}
          onChange={(event) => setSearch(event.target.value)}
          placeholder="Ofertă, club sau părinte"
          aria-label="Caută părerile după ofertă, club, numele sau emailul părintelui"
        />
      </div>

      {list.isLoading ? (
        <StatusView state="loading" title="Se încarcă părerile" />
      ) : list.isError ? (
        <StatusView state="error" title="Nu am putut încărca părerile." onRetry={() => void list.refetch()} />
      ) : answers.length === 0 ? (
        <StatusView
          state="empty"
          title={filtered ? 'Nicio părere pentru aceste filtre.' : 'Nicio părere primită încă.'}
        />
      ) : (
        <>
          <ul className="bg-card divide-y rounded-xl border" aria-label="Păreri primite">
            {answers.map((answer) => (
              <FeedbackRow
                key={answer.id}
                answer={answer}
                busy={hide.isPending || remove.isPending}
                onToggleHidden={(item) => hide.mutate(item)}
                onDelete={(item) => {
                  setTarget(item)
                  setConfirmOpen(true)
                }}
              />
            ))}
          </ul>
          {list.hasNextPage && (
            <Button
              type="button"
              variant="outline"
              className={`${TOUCH} w-full sm:w-auto`}
              disabled={list.isFetchingNextPage}
              onClick={() => void list.fetchNextPage()}
            >
              {list.isFetchingNextPage ? 'Se încarcă…' : 'Mai vechi'}
            </Button>
          )}
        </>
      )}
      <ConfirmDialog
        open={confirmOpen}
        onOpenChange={setConfirmOpen}
        title="Ștergi părerea?"
        description={`Părerea lui ${target?.parentName ?? ''} despre ${target?.offerTitle ?? 'această ofertă'} dispare definitiv, inclusiv pentru organizator. Ștergerea rămâne în jurnal.`}
        confirmLabel={remove.isPending ? 'Se șterge…' : 'Șterge părerea'}
        cancelLabel="Anulează"
        destructive
        pending={remove.isPending}
        onConfirm={() => target && remove.mutate(target)}
      />
    </div>
  )
}

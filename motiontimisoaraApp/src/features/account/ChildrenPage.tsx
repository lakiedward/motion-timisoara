import { useState } from 'react'
import { Link } from 'react-router-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Pencil, Plus, QrCode, Trash2 } from 'lucide-react'
import { toast } from 'sonner'

import {
  childAge,
  deleteChild,
  getMyChildHealthPending,
  getMyChildren,
  getMyEnrollments,
  type Child,
} from '@/api/account'
import { useAuth } from '@/lib/auth-context'
import { formatLevel } from '@/lib/level'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { ConfirmDialog } from '@/components/ui/confirm-dialog'
import { StatusView } from '@/components/ui/status-view'
import { activeOffersByChild } from './child-offers'
import { HealthConsentPending } from './HealthConsent'

const refusedForHistory = (error: unknown) =>
  (error as { hint?: string } | null)?.hint === 'child_has_history'

export default function ChildrenPage() {
  const qc = useQueryClient()
  const { user } = useAuth()
  const [pendingDelete, setPendingDelete] = useState<Child | null>(null)
  const {
    data: children = [],
    isLoading,
    isError,
    refetch,
  } = useQuery({ queryKey: ['children'], queryFn: getMyChildren })
  const enrollments = useQuery({
    queryKey: ['enrollments', user?.id],
    queryFn: getMyEnrollments,
    enabled: children.length > 0,
  })
  const offers = activeOffersByChild(enrollments.data ?? [])
  const healthPending = useQuery({
    queryKey: ['child-health-pending'],
    queryFn: getMyChildHealthPending,
    enabled: children.length > 0,
  })
  const pendingIds = new Set((healthPending.data ?? []).map((p) => p.child_id))

  const del = useMutation({
    mutationFn: (id: string) => deleteChild(id),
    onSuccess: () => {
      setPendingDelete(null)
      qc.invalidateQueries({ queryKey: ['children'] })
      qc.invalidateQueries({ queryKey: ['enrollments'] })
      toast.success('Copilul a fost șters.')
    },
    onError: (error) => {
      if (!refusedForHistory(error)) toast.error('Nu am putut șterge copilul.')
    },
  })

  const refused = refusedForHistory(del.error)
  const pendingOffers = pendingDelete ? (offers.get(pendingDelete.id) ?? []) : []

  return (
    <div>
      <div className="mb-6 flex items-center justify-between gap-4">
        <h1 className="font-display text-2xl font-bold">Copiii mei</h1>
        <Button asChild>
          <Link to="/account/child/new">
            <Plus /> Adaugă copil
          </Link>
        </Button>
      </div>

      {isLoading ? (
        <StatusView state="loading" rows={2} rowHeight={176} className="gap-4 sm:grid-cols-2" />
      ) : isError ? (
        <StatusView state="error" title="Nu am putut încărca copiii." onRetry={() => refetch()} />
      ) : children.length ? (
        <div className="grid gap-4 sm:grid-cols-2">
          {children.map((c) => (
            <ChildCard
              key={c.id}
              child={c}
              offers={offers.get(c.id) ?? []}
              healthPending={pendingIds.has(c.id)}
              deleting={del.isPending}
              onDelete={() => {
                del.reset()
                setPendingDelete(c)
              }}
            />
          ))}
        </div>
      ) : (
        <StatusView
          state="empty"
          title="Niciun copil adăugat încă."
          text="Adaugă copilul ca să-l poți înscrie la cursuri."
          action={
            <Button asChild className="mt-3">
              <Link to="/account/child/new">
                <Plus /> Adaugă primul copil
              </Link>
            </Button>
          }
        />
      )}

      <ConfirmDialog
        open={pendingDelete !== null}
        onOpenChange={(open) => !open && setPendingDelete(null)}
        title={pendingDelete ? `Ștergi copilul ${pendingDelete.name}?` : ''}
        description={
          refused
            ? undefined
            : 'Dacă nu are plăți, plăți cu cardul începute sau eșuate, prezență sau rezultate, ștergem profilul, toate datele copilului și înscrierile lui. Acțiunea nu se poate anula.'
        }
        confirmLabel="Șterge"
        cancelLabel={refused ? 'Închide' : undefined}
        confirmDisabled={refused}
        destructive
        pending={del.isPending}
        onConfirm={() => pendingDelete && del.mutate(pendingDelete.id)}
      >
        {refused ? (
          <p role="alert" className="bg-destructive/10 text-destructive rounded-md p-3 text-sm">
            Profilul lui {pendingDelete?.name} nu se poate șterge de aici, pentru că are o plată, o
            plată cu cardul începută sau eșuată, prezență sau rezultate. Nu am șters nimic. Datele
            de sănătate le poți șterge acum, retrăgând acordul din profilul copilului. Pentru
            celelalte date personale, scrie-ne din{' '}
            <Link className="font-medium underline underline-offset-4" to="/contact">
              pagina de contact
            </Link>
            .
          </p>
        ) : pendingOffers.length ? (
          <p
            role="alert"
            className="max-h-[35dvh] overflow-y-auto bg-destructive/10 text-destructive rounded-md p-3 text-sm"
          >
            {pendingDelete?.name} are înscrieri active: {pendingOffers.join(', ')}.
          </p>
        ) : enrollments.isError ? (
          <p role="alert" className="bg-destructive/10 text-destructive rounded-md p-3 text-sm">
            Nu am putut verifica înscrierile copilului.
          </p>
        ) : null}
      </ConfirmDialog>
    </div>
  )
}

function ChildCard({
  child: c,
  offers,
  healthPending,
  deleting,
  onDelete,
}: {
  child: Child
  offers: string[]
  healthPending: boolean
  deleting: boolean
  onDelete: () => void
}) {
  return (
    <Card className="gap-4 px-6">
      <div className="flex items-center gap-3">
        <span className="bg-primary/10 text-primary grid size-12 shrink-0 place-items-center rounded-full font-bold">
          {c.name.charAt(0)}
        </span>
        <div className="min-w-0 flex-1">
          <div className="font-semibold break-words">{c.name}</div>
          <div className="text-muted-foreground text-sm">
            {childAge(c.birth_date)} ani{c.level ? ` · ${formatLevel(c.level)}` : ''}
          </div>
        </div>
      </div>
      {(offers.length > 0 || c.allergies || c.emergency_phone) && (
        <div className="text-muted-foreground space-y-0.5 text-sm">
          {offers.length > 0 && <div>Înscris la: {offers.join(', ')}</div>}
          {c.allergies && <div>Alergii: {c.allergies}</div>}
          {c.emergency_phone && <div>Contact urgență: {c.emergency_phone}</div>}
        </div>
      )}
      {healthPending && <HealthConsentPending childId={c.id} name={c.name} />}
      <div className="mt-auto grid grid-cols-2 gap-2 lg:flex lg:flex-wrap">
        <Button asChild variant="outline">
          <Link
            to={`/account/attendance?copil=${encodeURIComponent(c.id)}`}
            aria-label={`Vezi prezența pentru ${c.name}`}
          >
            Vezi prezența
          </Link>
        </Button>
        <Button asChild variant="outline">
          <Link to={`/account/child/${c.id}/qr`}>
            <QrCode className="hidden lg:inline" /> Cod QR
          </Link>
        </Button>
        <Button asChild variant="outline">
          <Link to={`/account/child/${c.id}`}>
            <Pencil className="hidden lg:inline" /> Editează
          </Link>
        </Button>
        <Button variant="ghost" className="text-destructive" disabled={deleting} onClick={onDelete}>
          <Trash2 className="hidden lg:inline" /> Șterge
        </Button>
      </div>
    </Card>
  )
}

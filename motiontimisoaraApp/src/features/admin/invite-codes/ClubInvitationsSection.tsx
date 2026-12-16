import { useMemo, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Ban } from 'lucide-react'
import { Link } from 'react-router-dom'
import { toast } from 'sonner'

import {
  ADMIN_CLUB_INVITATIONS_QUERY_KEY,
  getAdminClubInvitations,
  revokeClubInvitation,
  type AdminClubInvitation,
  type ClubInvitationState,
} from '@/api/invite-codes/admin-club-invitations'
import { FilterSearch } from '@/components/catalog-filters/FilterSearch'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader } from '@/components/ui/card'
import { ConfirmDialog } from '@/components/ui/confirm-dialog'
import { SelectMenu } from '@/components/ui/select-menu'
import { StatusView } from '@/components/ui/status-view'

import { invitationTimeLabel } from './club-invitation-time'

const STATE_LABEL: Record<ClubInvitationState, string> = {
  active: 'Activ',
  used: 'Folosit',
  expired: 'Expirat',
  revoked: 'Anulat',
}

const SCOPE_OPTIONS = [
  { value: 'active', label: 'Doar active' },
  { value: 'all', label: 'Toate' },
]

function matches(invitation: AdminClubInvitation, query: string) {
  const needle = query.trim().toLocaleLowerCase('ro-RO')
  if (!needle) return true
  return `${invitation.code} ${invitation.clubName} ${invitation.createdByName ?? ''}`
    .toLocaleLowerCase('ro-RO')
    .includes(needle)
}

function InvitationRow({
  invitation,
  onRevoke,
}: {
  invitation: AdminClubInvitation
  onRevoke: (invitation: AdminClubInvitation) => void
}) {
  return (
    <li className="flex min-w-0 items-center gap-2 px-3 py-2 sm:gap-3 sm:px-4">
      <div className="min-w-0 flex-1">
        <div className="flex min-w-0 items-center gap-2">
          <code className="bg-muted shrink-0 rounded px-1.5 py-0.5 font-mono text-sm">
            {invitation.code}
          </code>
          <Badge variant={invitation.status === 'active' ? 'success' : 'outline'}>
            {STATE_LABEL[invitation.status]}
          </Badge>
          <span className="text-muted-foreground text-xs" title="Utilizări">
            {invitation.currentUses}/{invitation.maxUses}
          </span>
        </div>
        <p className="text-foreground mt-0.5 truncate text-sm">
          <Link
            to={`/admin/clubs/${invitation.clubId}/edit`}
            className="font-medium underline-offset-4 hover:underline"
          >
            {invitation.clubName}
          </Link>
        </p>
        <p className="text-muted-foreground text-xs">{invitationTimeLabel(invitation)}</p>
      </div>
      {invitation.status === 'active' && (
        <Button
          type="button"
          variant="outline"
          className="size-touch-target shrink-0 px-0 sm:w-auto sm:px-3"
          aria-label={`Anulează codul ${invitation.code} al clubului ${invitation.clubName}`}
          title="Anulează codul"
          onClick={() => onRevoke(invitation)}
        >
          <Ban aria-hidden="true" />
          <span className="hidden sm:inline">Anulează</span>
        </Button>
      )}
    </li>
  )
}

export default function ClubInvitationsSection() {
  const qc = useQueryClient()
  const [scope, setScope] = useState('active')
  const [query, setQuery] = useState('')
  const [target, setTarget] = useState<AdminClubInvitation | null>(null)
  const [confirmOpen, setConfirmOpen] = useState(false)
  const includeInactive = scope === 'all'

  const list = useQuery({
    queryKey: [...ADMIN_CLUB_INVITATIONS_QUERY_KEY, includeInactive],
    queryFn: () => getAdminClubInvitations(includeInactive),
  })
  const visible = useMemo(
    () => (list.data ?? []).filter((invitation) => matches(invitation, query)),
    [list.data, query],
  )

  const openConfirm = (invitation: AdminClubInvitation) => {
    setTarget(invitation)
    setConfirmOpen(true)
  }

  const revoke = useMutation({
    mutationFn: (invitation: AdminClubInvitation) => revokeClubInvitation(invitation.id),
    onSuccess: (changed, invitation) => {
      toast.success(
        changed ? `Codul ${invitation.code} a fost anulat.` : 'Codul nu mai era activ.',
      )
      setConfirmOpen(false)
      void qc.invalidateQueries({ queryKey: ADMIN_CLUB_INVITATIONS_QUERY_KEY })
    },
    onError: (error) => toast.error(error.message),
  })

  return (
    <section aria-labelledby="club-invitations-heading">
      <Card>
        <CardHeader className="gap-2">
          <h2 id="club-invitations-heading" className="font-display text-foreground text-xl font-bold">
            Coduri de club
          </h2>
          <p className="text-muted-foreground text-sm">
            Linkurile și codurile prin care cluburile invită antrenori. Anularea oprește codul imediat și
            rămâne în jurnal.
          </p>
          <div className="flex flex-wrap gap-2">
            <SelectMenu
              className="w-full sm:w-44"
              value={scope}
              onValueChange={setScope}
              options={SCOPE_OPTIONS}
              aria-label="Ce coduri de club arăt"
            />
            <FilterSearch
              className="w-full sm:w-72"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Cod sau club"
              aria-label="Caută codurile de club după cod, club sau cine l-a creat"
            />
          </div>
        </CardHeader>
        <CardContent>
          {list.isLoading ? (
            <StatusView state="loading" title="Se încarcă codurile cluburilor" />
          ) : list.isError ? (
            <StatusView
              state="error"
              title="Nu am putut încărca codurile cluburilor."
              onRetry={() => void list.refetch()}
            />
          ) : visible.length === 0 ? (
            <StatusView
              state="empty"
              title={includeInactive ? 'Niciun cod de club.' : 'Niciun cod de club activ.'}
            />
          ) : (
            <ul className="divide-y rounded-xl border" aria-label="Coduri de club">
              {visible.map((invitation) => (
                <InvitationRow key={invitation.id} invitation={invitation} onRevoke={openConfirm} />
              ))}
            </ul>
          )}
        </CardContent>
      </Card>
      <ConfirmDialog
        open={confirmOpen}
        onOpenChange={setConfirmOpen}
        title={`Anulezi codul ${target?.code ?? ''}?`}
        description={`Codul clubului ${target?.clubName ?? ''} nu mai poate fi folosit, nici prin link. Antrenorii deja intrați în club rămân.`}
        confirmLabel={revoke.isPending ? 'Se anulează…' : 'Anulează codul'}
        cancelLabel="Renunță"
        destructive
        pending={revoke.isPending}
        onConfirm={() => target && revoke.mutate(target)}
      />
    </section>
  )
}

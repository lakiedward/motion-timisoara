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
import { inviteExpiryLabel } from '@/components/invite-codes/invite-code-overview'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader } from '@/components/ui/card'
import { ConfirmDialog } from '@/components/ui/confirm-dialog'
import { SelectMenu } from '@/components/ui/select-menu'
import { StatusView } from '@/components/ui/status-view'

const TOUCH = 'h-touch-target min-h-touch-target lg:h-9 lg:min-h-9'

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
  timezone,
  onRevoke,
}: {
  invitation: AdminClubInvitation
  timezone: string
  onRevoke: (invitation: AdminClubInvitation) => void
}) {
  return (
    <li className="flex min-w-0 items-start gap-3 px-4 py-3">
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-2">
          <code className="bg-muted rounded px-2 py-0.5 font-mono text-sm break-all">
            {invitation.code}
          </code>
          <Badge variant={invitation.status === 'active' ? 'success' : 'outline'}>
            {STATE_LABEL[invitation.status]}
          </Badge>
        </div>
        <p className="text-foreground mt-1 text-sm break-words">
          <Link to={`/admin/clubs/${invitation.clubId}/edit`} className="font-medium underline-offset-4 hover:underline">
            {invitation.clubName}
          </Link>
          {' · '}
          Utilizări {invitation.currentUses}/{invitation.maxUses}
        </p>
        <p className="text-muted-foreground truncate text-xs">
          {invitation.status === 'revoked' && invitation.revokedAt
            ? inviteExpiryLabel(invitation.revokedAt, timezone).replace('A expirat pe', 'Anulat pe')
            : inviteExpiryLabel(invitation.expiresAt, timezone)}
        </p>
      </div>
      {invitation.status === 'active' && (
        <Button
          type="button"
          variant="outline"
          size="sm"
          className={TOUCH}
          aria-label={`Anulează codul ${invitation.code} al clubului ${invitation.clubName}`}
          onClick={() => onRevoke(invitation)}
        >
          <Ban aria-hidden="true" /> Anulează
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
  const timezone = Intl.DateTimeFormat().resolvedOptions().timeZone
  const includeInactive = scope === 'all'

  const list = useQuery({
    queryKey: [...ADMIN_CLUB_INVITATIONS_QUERY_KEY, includeInactive],
    queryFn: () => getAdminClubInvitations(includeInactive),
  })
  const visible = useMemo(
    () => (list.data ?? []).filter((invitation) => matches(invitation, query)),
    [list.data, query],
  )

  const revoke = useMutation({
    mutationFn: (invitation: AdminClubInvitation) => revokeClubInvitation(invitation.id),
    onSuccess: (changed, invitation) => {
      toast.success(
        changed ? `Codul ${invitation.code} a fost anulat.` : 'Codul nu mai era activ.',
      )
      setTarget(null)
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
                <InvitationRow
                  key={invitation.id}
                  invitation={invitation}
                  timezone={timezone}
                  onRevoke={setTarget}
                />
              ))}
            </ul>
          )}
        </CardContent>
      </Card>
      <ConfirmDialog
        open={!!target}
        onOpenChange={(open) => !open && setTarget(null)}
        title={`Anulezi codul ${target?.code ?? ''}?`}
        description={`Codul clubului ${target?.clubName ?? ''} nu mai poate fi folosit, nici prin link. Antrenorii deja intrați în club rămân.`}
        confirmLabel={revoke.isPending ? 'Se anulează…' : 'Anulează codul'}
        destructive
        pending={revoke.isPending}
        onConfirm={() => target && revoke.mutate(target)}
      />
    </section>
  )
}

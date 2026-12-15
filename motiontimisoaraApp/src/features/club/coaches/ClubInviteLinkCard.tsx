import { useState } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { Link2, Share2 } from 'lucide-react'

import { generateClubCode } from '@/api/club'
import CopyInviteValueButton from '@/components/invite-codes/CopyInviteValueButton'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader } from '@/components/ui/card'
import {
  INVITATION_LINK_DAYS,
  INVITATION_LINK_USES,
  invitationExpiry,
  invitationMessage,
  invitationUrl,
  shareInvitation,
  type ShareOutcome,
} from '@/features/auth/invitation/invitation-link'

const OUTCOME_TEXT: Record<Exclude<ShareOutcome, 'shared' | 'cancelled'>, string> = {
  copied: 'Mesajul a fost copiat. Lipește-l în WhatsApp, SMS sau email.',
  failed: 'Nu am putut deschide trimiterea. Copiază mesajul de mai jos.',
}

export default function ClubInviteLinkCard({
  clubId,
  clubName,
}: {
  clubId: string | undefined
  clubName: string | undefined
}) {
  const queryClient = useQueryClient()
  const [message, setMessage] = useState<string | null>(null)
  const [outcome, setOutcome] = useState<ShareOutcome | null>(null)
  const create = useMutation({
    mutationFn: () => generateClubCode(clubId!, INVITATION_LINK_USES, invitationExpiry()),
    onSuccess: (code) => {
      setOutcome(null)
      setMessage(invitationMessage(clubName ?? '', invitationUrl(window.location.origin, code)))
      void queryClient.invalidateQueries({ queryKey: ['club-codes', clubId] })
    },
  })
  const ready = !!clubId && !!clubName

  return (
    <section aria-labelledby="club-invite-link-heading">
      <Card>
        <CardHeader className="gap-2">
          <h2
            id="club-invite-link-heading"
            className="font-display text-xl font-bold text-foreground"
          >
            Invită un antrenor
          </h2>
          <p className="text-muted-foreground text-sm">
            Trimite-i un link. Îl poate folosi o singură dată, timp de {INVITATION_LINK_DAYS} zile,
            ca să își facă cont sau să intre cu contul lui și să se alăture clubului.
          </p>
        </CardHeader>
        <CardContent className="space-y-3">
          {!message ? (
            <Button
              type="button"
              className="min-h-touch-target"
              disabled={!ready || create.isPending}
              onClick={() => create.mutate()}
            >
              <Link2 /> {create.isPending ? 'Se creează…' : 'Creează link de invitație'}
            </Button>
          ) : (
            <div className="bg-success/10 border-success/30 space-y-3 rounded-2xl border p-3">
              <p className="text-sm break-words" data-testid="club-invite-message">
                {message}
              </p>
              <div className="flex flex-wrap items-start gap-2">
                <Button
                  type="button"
                  className="min-h-touch-target"
                  onClick={() => void shareInvitation(message).then(setOutcome)}
                >
                  <Share2 /> Trimite
                </Button>
                <CopyInviteValueButton
                  value={message}
                  label="Copiază mesajul de invitație"
                  successMessage="Mesajul a fost copiat."
                />
                <Button
                  type="button"
                  variant="ghost"
                  className="min-h-touch-target"
                  disabled={create.isPending}
                  onClick={() => create.mutate()}
                >
                  Link nou
                </Button>
              </div>
              {outcome === 'copied' || outcome === 'failed' ? (
                <p
                  role={outcome === 'failed' ? 'alert' : 'status'}
                  className="text-muted-foreground text-xs"
                >
                  {OUTCOME_TEXT[outcome]}
                </p>
              ) : null}
            </div>
          )}
          {create.isError && (
            <p role="alert" className="text-destructive text-sm">
              Nu am putut crea linkul. Încearcă din nou.
            </p>
          )}
        </CardContent>
      </Card>
    </section>
  )
}

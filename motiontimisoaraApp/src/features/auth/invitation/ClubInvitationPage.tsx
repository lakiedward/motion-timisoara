import { useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { CircleAlert, UserPlus } from 'lucide-react'
import { toast } from 'sonner'

import {
  joinClubByInvitation,
  previewClubInvitation,
} from '@/api/coach-registration/club-membership'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { useAuth } from '@/lib/auth-context'
import { AuthLayout } from '../AuthLayout'
import { saveCoachInvitationDraft } from '../coach/invitation-draft'
import { withReturnUrl } from '../return-url'
import { invitationPath, isInvitationCode } from './invitation-link'

const HOME_LINK = (
  <Link to="/" className="text-primary min-h-touch-target inline-flex items-center font-semibold">
    Mergi la pagina principală
  </Link>
)

const CLOSED_TITLES = {
  invalid: 'Invitația nu este validă',
  expired: 'Invitația a expirat',
  used: 'Invitația a fost deja folosită',
} as const

function ClosedInvitation({
  status,
  clubName,
}: {
  status: keyof typeof CLOSED_TITLES
  clubName: string | null
}) {
  return (
    <AuthLayout title={CLOSED_TITLES[status]} footer={HOME_LINK}>
      <p className="text-muted-foreground text-sm">
        {status === 'invalid'
          ? 'Verifică linkul primit sau cere clubului o invitație nouă.'
          : `Cere ${clubName ? `clubului ${clubName}` : 'clubului'} o invitație nouă.`}
      </p>
    </AuthLayout>
  )
}

export default function ClubInvitationPage() {
  const code = useParams().code?.trim() ?? ''
  const validCode = isInvitationCode(code)
  const { user, loading } = useAuth()
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const preview = useQuery({
    queryKey: ['club-invitation-preview', code],
    queryFn: () => previewClubInvitation(code),
    enabled: validCode,
    retry: 1,
  })

  if (!validCode) return <ClosedInvitation status="invalid" clubName={null} />
  if (preview.data && preview.data.status !== 'valid')
    return <ClosedInvitation status={preview.data.status} clubName={preview.data.clubName} />

  const clubName = preview.data?.clubName ?? null
  const ready = !loading && !preview.isPending

  const continueAsNewCoach = async () => {
    setBusy(true)
    setError(null)
    try {
      await saveCoachInvitationDraft(code)
      navigate('/register-coach')
    } catch {
      setError('Nu am putut pregăti invitația. Încearcă din nou.')
      setBusy(false)
    }
  }

  const joinClub = async () => {
    setBusy(true)
    setError(null)
    const result = await joinClubByInvitation(code)
    if (result.error) {
      setError(result.error.message)
      setBusy(false)
      return
    }
    toast.success(
      result.alreadyMember
        ? `Faci deja parte din ${result.clubName}.`
        : `Te-ai alăturat clubului ${result.clubName}.`,
    )
    await queryClient.invalidateQueries({ queryKey: ['my-coach-clubs'] })
    navigate('/coach/profile', { replace: true })
  }

  return (
    <AuthLayout
      title="Invitație de antrenor"
      subtitle={
        clubName
          ? `Clubul ${clubName} te invită să te înscrii în Motion România ca antrenor.`
          : 'Un club te invită să te înscrii în Motion România ca antrenor.'
      }
      footer={HOME_LINK}
    >
      <div className="space-y-4 text-sm">
        <span className="bg-primary/10 text-primary grid size-12 place-items-center rounded-full">
          <UserPlus className="size-6" aria-hidden="true" />
        </span>
        {error && (
          <p
            className="bg-destructive/10 text-destructive flex items-start gap-2 rounded-md px-3 py-2"
            role="alert"
          >
            <CircleAlert className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
            {error}
          </p>
        )}
        {preview.isError && (
          <p role="status" className="text-muted-foreground">
            Nu am putut verifica acum invitația. O verificăm când continui.
          </p>
        )}
        {!ready ? (
          <div role="status" aria-label="Se încarcă invitația" className="space-y-3">
            <Skeleton className="h-11 rounded-xl" />
            <Skeleton className="h-11 rounded-xl" />
          </div>
        ) : !user ? (
          <div className="space-y-3">
            <Button
              type="button"
              className="w-full"
              disabled={busy}
              onClick={() => void continueAsNewCoach()}
            >
              Creează cont de antrenor
            </Button>
            <Button asChild variant="outline" className="w-full">
              <Link to={withReturnUrl('/login', invitationPath(code))}>Am deja cont</Link>
            </Button>
          </div>
        ) : user.role === 'COACH' ? (
          <Button type="button" className="w-full" disabled={busy} onClick={() => void joinClub()}>
            {busy ? 'Se verifică…' : 'Intră în club'}
          </Button>
        ) : user.role === 'PARENT' ? (
          <div className="space-y-3">
            <p className="text-muted-foreground">
              Ești conectat cu un cont de părinte. Continuă ca să activezi contul de antrenor.
            </p>
            <Button
              type="button"
              className="w-full"
              disabled={busy}
              onClick={() => void continueAsNewCoach()}
            >
              Continuă ca antrenor
            </Button>
          </div>
        ) : (
          <p role="alert" className="text-muted-foreground">
            Contul cu care ești conectat nu poate deveni cont de antrenor. Deconectează-te și
            deschide linkul din nou.
          </p>
        )}
      </div>
    </AuthLayout>
  )
}

import { useRef, useState, type ReactNode } from 'react'
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { CircleAlert, CircleCheck } from 'lucide-react'

import { signOut, type Role } from '@/api/auth'
import { galleryQueryKey } from '@/api/photo-gallery'
import {
  getPhotoUploadLink,
  markPhotoUploadLinkUsed,
  type PhotoPlace,
  type PhotoUploadLink,
} from '@/api/photo-upload-links'
import { AuthLayout } from '@/features/auth/AuthLayout'
import { GalleryPhotosEditor } from '@/features/photo-gallery/GalleryPhotosEditor'
import { Button } from '@/components/ui/button'
import { StatusView } from '@/components/ui/status-view'
import { useAuth } from '@/lib/auth-context'
import { cn } from '@/lib/utils'
import { PLACE_INFO, editPath, galleryTarget } from './places'
import { SinglePhotoUpload } from './SinglePhotoUpload'
import { addGalleryPhotos, type LinkClosed, type SinglePlace, type UploadTarget } from './upload'
import { useLinkExpiry } from './use-link-expiry'

const TITLE = 'Încarci poze'
const LINK_CLASS = 'text-primary min-h-touch-target inline-flex items-center font-semibold'

const ora = new Intl.DateTimeFormat('ro-RO', { hour: '2-digit', minute: '2-digit' })

type Blocked = Exclude<PhotoUploadLink['status'], 'ready'>

const BLOCKED: Record<Blocked, { title: string; text: string }> = {
  not_found: {
    title: 'Linkul nu există sau e pentru alt cont',
    text: 'Verifică dacă ești conectat cu contul care a cerut linkul.',
  },
  expired: {
    title: 'Linkul a expirat',
    text: 'Un link ține 30 de minute. Cere asistentului unul nou sau schimbă poza din pagina de editare.',
  },
  used: {
    title: 'Linkul a fost deja folosit',
    text: 'Un link merge o singură dată. Cere asistentului unul nou sau schimbă poza din pagina de editare.',
  },
  target_missing: {
    title: 'Nu mai găsim ce voiai să schimbi',
    text: 'A fost șters sau nu mai ai acces la el.',
  },
}

function Note({ tone, children }: { tone: 'success' | 'warning' | 'error'; children: ReactNode }) {
  const Icon = tone === 'success' ? CircleCheck : CircleAlert
  return (
    <p
      role={tone === 'error' ? 'alert' : 'status'}
      className={cn(
        'flex items-start gap-2 rounded-md px-3 py-2 text-sm font-medium',
        tone === 'success' && 'bg-success/14 text-success-ink',
        tone === 'warning' && 'bg-muted text-foreground',
        tone === 'error' && 'bg-destructive/10 text-destructive',
      )}
    >
      <Icon className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
      <span>{children}</span>
    </p>
  )
}

function BlockedView({ link, role, email }: { link: PhotoUploadLink; role: Role; email: string }) {
  const status = link.status as Blocked
  const navigate = useNavigate()
  const location = useLocation()
  const [leaving, setLeaving] = useState(false)
  const [signOutFailed, setSignOutFailed] = useState(false)
  const copy = BLOCKED[status]
  const target = editPath(role, link.place, link.targetId, status !== 'target_missing')

  const switchAccount = async () => {
    setLeaving(true)
    setSignOutFailed(false)
    try {
      const result = await signOut()
      if (result?.error) throw result.error
      navigate(`/login?returnUrl=${encodeURIComponent(location.pathname)}`, { replace: true })
    } catch {
      setSignOutFailed(true)
      setLeaving(false)
    }
  }

  return (
    <div className="flex flex-col gap-3">
      <StatusView state="error" className="px-4 py-6" title={copy.title} text={copy.text} />
      {status === 'not_found' && (
        <>
          <p className="text-muted-foreground text-sm">
            Conectat ca <span className="text-foreground font-medium break-all">{email}</span>
          </p>
          {signOutFailed && <Note tone="error">Nu te-am putut deconecta. Încearcă din nou.</Note>}
          <Button type="button" disabled={leaving} onClick={() => void switchAccount()}>
            {leaving ? 'Te deconectăm…' : 'Schimbă contul'}
          </Button>
        </>
      )}
      <Button asChild variant="outline">
        <Link to={target}>
          {status === 'not_found' || status === 'target_missing'
            ? 'Mergi la contul tău'
            : 'Deschide pagina de editare'}
        </Link>
      </Button>
    </div>
  )
}

function Picker({
  target,
  onUploaded,
  onSaved,
  onClosed,
  stillValid,
  done,
}: {
  target: UploadTarget
  onUploaded: () => void
  onSaved: (linkUsed: boolean, warning?: string) => void
  onClosed: (reason: LinkClosed) => void
  stillValid: () => boolean
  done: boolean
}) {
  const qc = useQueryClient()
  const { place } = target
  const gallery = galleryTarget(place, target.targetId)
  if (gallery) {
    return (
      <div className="flex flex-col gap-3">
        <GalleryPhotosEditor
          tinta={gallery}
          placeholder="Ex.: Încălzirea"
          stergereDescriere="Poza dispare din galerie. Dacă o vrei înapoi, trebuie s-o încarci din nou."
          onChanged={() => void qc.invalidateQueries({ queryKey: galleryQueryKey(gallery) })}
          onAdded={onUploaded}
          actionsFirst
          previewCount={4}
          canAdd={stillValid}
          addingClosed={done}
          adaugaPoze={(files, existing) => addGalleryPhotos(target, files, existing, onClosed)}
        />
      </div>
    )
  }
  return (
    <SinglePhotoUpload
      link={{ ...target, place: place as SinglePlace }}
      label={PLACE_INFO[place].label}
      onSaved={onSaved}
      onClosed={onClosed}
      canUpload={stillValid}
    />
  )
}

function ReadyView({ link, role }: { link: PhotoUploadLink; role: Role }) {
  const place = link.place as PhotoPlace
  const targetId = link.targetId as string
  const info = PLACE_INFO[place]
  const { expired, stillValid } = useLinkExpiry(link.expiresAt)
  const mark = useMutation({ mutationFn: () => markPhotoUploadLinkUsed(link.id) })
  const [saved, setSaved] = useState(false)
  const [warning, setWarning] = useState<string | null>(null)
  const [closed, setClosed] = useState<LinkClosed | null>(null)
  const closedNow = useRef(false)
  const uploaded = saved || !mark.isIdle

  const onUploaded = () => {
    if (closedNow.current || saved || mark.isSuccess || mark.isPending) return
    mark.mutate()
  }

  const onSaved = (linkUsed: boolean, note?: string) => {
    if (note) setWarning(note)
    if (linkUsed) setSaved(true)
    else onUploaded()
  }

  const onClosed = (reason: LinkClosed) => {
    closedNow.current = true
    setClosed(reason)
  }

  if (closed) {
    return <BlockedView link={{ ...link, status: closed }} role={role} email="" />
  }

  if (expired && !uploaded) {
    return <BlockedView link={{ ...link, status: 'expired' }} role={role} email="" />
  }

  const progress =
    saved || mark.isSuccess ? (
      <div className="flex flex-col gap-2">
        <Note tone="success">Gata. Întoarce-te în conversația cu asistentul.</Note>
        {warning && <Note tone="warning">{warning}</Note>}
      </div>
    ) : mark.isError ? (
      <div className="flex flex-col gap-2">
        <Note tone="error">
          Poza e salvată, dar nu am putut închide linkul. Verifică internetul și încearcă din nou.
        </Note>
        <Button type="button" variant="outline" onClick={() => mark.mutate()}>
          Reîncearcă
        </Button>
      </div>
    ) : mark.isPending ? (
      <p role="status" className="text-muted-foreground text-sm">
        Se închide linkul…
      </p>
    ) : null

  return (
    <div className="flex flex-col gap-4">
      <section
        aria-labelledby="photo-upload-target"
        className="bg-card text-card-foreground rounded-xl border px-4 py-3"
      >
        {link.targetName && <p className="text-muted-foreground text-sm">{info.label}</p>}
        <h2 id="photo-upload-target" className="line-clamp-2 font-semibold break-words">
          {link.targetName ?? info.label}
        </h2>
        {link.expiresAt && (
          <p className="text-muted-foreground text-sm">
            Linkul merge până la{' '}
            <time dateTime={link.expiresAt}>{ora.format(new Date(link.expiresAt))}</time>.
          </p>
        )}
      </section>

      {progress}

      {expired ? (
        <p className="text-muted-foreground text-sm">
          Linkul a expirat. Pentru alte poze, cere asistentului un link nou.
        </p>
      ) : (
        <Picker
          target={{ id: link.id, place, targetId }}
          onUploaded={onUploaded}
          onSaved={onSaved}
          onClosed={onClosed}
          stillValid={stillValid}
          done={uploaded}
        />
      )}

      <Link to={editPath(role, place, targetId)} className={LINK_CLASS}>
        Deschide pagina de editare
      </Link>
    </div>
  )
}

export default function PhotoUploadPage() {
  const { linkId = '' } = useParams()
  const { user } = useAuth()
  const { data, isError, refetch, isFetching } = useQuery({
    queryKey: ['photo-upload-link', user?.id ?? null, linkId],
    queryFn: () => getPhotoUploadLink(linkId),
    enabled: !!user,
    staleTime: Infinity,
    gcTime: 0,
    refetchOnWindowFocus: false,
  })

  if (isError) {
    return (
      <AuthLayout title={TITLE} topOnMobile>
        <StatusView
          state="error"
          className="px-4 py-6"
          title="Nu am putut deschide linkul"
          text="Verifică internetul și încearcă din nou."
          onRetry={() => void refetch()}
          retryLabel="Încearcă din nou"
          retrying={isFetching}
        />
      </AuthLayout>
    )
  }

  if (!data || !user) {
    return (
      <AuthLayout title={TITLE} topOnMobile>
        <StatusView state="loading" title="Se deschide linkul" rows={2} rowHeight={72} />
      </AuthLayout>
    )
  }

  return (
    <AuthLayout title={TITLE} topOnMobile>
      {data.status === 'ready' ? (
        <ReadyView link={data} role={user.role} />
      ) : (
        <BlockedView link={data} role={user.role} email={user.email} />
      )}
    </AuthLayout>
  )
}

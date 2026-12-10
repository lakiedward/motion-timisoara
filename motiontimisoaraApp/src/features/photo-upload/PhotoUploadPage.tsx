import { useRef, useState } from 'react'
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { CircleCheck } from 'lucide-react'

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
import { PLACE_INFO, editPath, galleryTarget } from './places'
import { SinglePhotoUpload } from './SinglePhotoUpload'
import type { SinglePlace } from './upload'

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

function BlockedView({ link, role, email }: { link: PhotoUploadLink; role: Role; email: string }) {
  const status = link.status as Blocked
  const navigate = useNavigate()
  const location = useLocation()
  const [leaving, setLeaving] = useState(false)
  const copy = BLOCKED[status]
  const target = editPath(role, link.place, link.targetId, status !== 'target_missing')

  const switchAccount = async () => {
    setLeaving(true)
    await signOut()
    navigate(`/login?returnUrl=${encodeURIComponent(location.pathname)}`, { replace: true })
  }

  return (
    <div className="flex flex-col gap-3">
      <StatusView state="error" className="px-4 py-6" title={copy.title} text={copy.text} />
      {status === 'not_found' && (
        <>
          <p className="text-muted-foreground text-sm">
            Conectat ca <span className="text-foreground font-medium break-all">{email}</span>
          </p>
          <Button type="button" disabled={leaving} onClick={() => void switchAccount()}>
            Schimbă contul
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
  place,
  targetId,
  onUploaded,
}: {
  place: PhotoPlace
  targetId: string
  onUploaded: () => void
}) {
  const qc = useQueryClient()
  const gallery = galleryTarget(place, targetId)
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
        />
      </div>
    )
  }
  return (
    <SinglePhotoUpload
      place={place as SinglePlace}
      targetId={targetId}
      label={PLACE_INFO[place].label}
      onUploaded={onUploaded}
    />
  )
}

function ReadyView({ link, role }: { link: PhotoUploadLink; role: Role }) {
  const place = link.place as PhotoPlace
  const targetId = link.targetId as string
  const info = PLACE_INFO[place]
  const [done, setDone] = useState(false)
  const marked = useRef(false)

  const onUploaded = () => {
    setDone(true)
    if (marked.current) return
    marked.current = true
    markPhotoUploadLinkUsed(link.id).catch(() => {
      marked.current = false
    })
  }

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

      {done && (
        <p
          role="status"
          className="bg-success/14 text-success-ink flex items-start gap-2 rounded-md px-3 py-2 text-sm font-medium"
        >
          <CircleCheck className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
          Gata. Întoarce-te în conversația cu asistentul.
        </p>
      )}

      <Picker place={place} targetId={targetId} onUploaded={onUploaded} />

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

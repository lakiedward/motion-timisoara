import {
  ASSISTANT_INBOX_LAUNCHED,
  separateAccess,
  inboxScope,
} from '@/components/connected-assistants/inbox-notice'
import { useEffect } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { useMutation, useQuery } from '@tanstack/react-query'
import { Bot, CircleAlert } from 'lucide-react'

import {
  OAUTH_CONSENT_ERROR,
  OAUTH_ROLE_REFUSED,
  OAuthConsentError,
  approveOAuthRequest,
  denyOAuthRequest,
  getOAuthRequest,
  type OAuthConsentRequest,
} from '@/api/oauth-consent'
import { AuthLayout } from '@/features/auth/AuthLayout'
import { Button } from '@/components/ui/button'
import { StatusView } from '@/components/ui/status-view'
import { useAuth } from '@/lib/auth-context'

const TITLE = 'Conectezi un asistent AI'

type Consent = Extract<OAuthConsentRequest, { kind: 'consent' }>

function leaveTo(url: string) {
  window.location.assign(url)
}

function ErrorNote({ message }: { message: string }) {
  return (
    <p
      role="alert"
      className="bg-destructive/10 text-destructive flex items-start gap-2 rounded-md px-3 py-2 text-sm"
    >
      <CircleAlert className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
      {message}
    </p>
  )
}

function ConsentView({ request }: { request: Consent }) {
  const decide = useMutation({
    mutationFn: (allow: boolean) =>
      allow
        ? approveOAuthRequest(request.authorizationId)
        : denyOAuthRequest(request.authorizationId),
    onSuccess: leaveTo,
  })
  const busy = decide.isPending || decide.isSuccess
  const failure =
    decide.error instanceof OAuthConsentError
      ? decide.error.message
      : decide.error && OAUTH_CONSENT_ERROR
  const account = request.role === 'CLUB' ? 'club' : 'antrenor'

  return (
    <div className="flex flex-col gap-2">
      <section
        aria-label="Asistentul care cere acces"
        className="bg-card text-card-foreground flex flex-col gap-2 rounded-xl border p-3"
      >
        <div className="flex items-center gap-3">
          <span className="bg-accent text-accent-foreground grid size-10 shrink-0 place-items-center rounded-full">
            <Bot className="size-5" aria-hidden="true" />
          </span>
          <div className="min-w-0">
            <p className="line-clamp-2 font-semibold break-words">{request.clientName}</p>
            {request.clientHost && (
              <p className="text-muted-foreground truncate text-sm">{request.clientHost}</p>
            )}
          </div>
        </div>
        {request.allowed && (
          <p className="text-sm">
            Poate vedea și modifica datele din următoarele secțiuni ale contului tău de {account}:
            cursuri, tabere, locații, anunțuri, prezență și plăți cash. Vede numele, vârsta și
            prezența copiilor înscriși la ofertele tale. Aceste date ajung la furnizorul
            asistentului ales de tine. Nu vede datele de sănătate și contactele părinților. Poți
            opri accesul oricând din profilul tău, la „Asistenți conectați”.
          </p>
        )}
        {ASSISTANT_INBOX_LAUNCHED && request.allowed && (
          <div className="text-sm">
            <p>{separateAccess}</p>
            <details>
              <summary className="min-h-touch-target cursor-pointer py-3 font-semibold text-primary">
                Ce poate face cu notificările?
              </summary>
              <p>{inboxScope}</p>
            </details>
          </div>
        )}
      </section>

      <p className="text-muted-foreground text-sm">
        Conectat ca <span className="text-foreground font-medium break-all">{request.email}</span>
        {request.redirectHost && (
          <>
            . După răspuns te întorci la{' '}
            <span className="text-foreground font-medium break-all">{request.redirectHost}</span>.
          </>
        )}
      </p>

      {!request.allowed && <ErrorNote message={OAUTH_ROLE_REFUSED} />}
      {failure && <ErrorNote message={failure} />}

      {request.allowed ? (
        <div className="flex flex-col gap-3">
          <Button type="button" disabled={busy} onClick={() => decide.mutate(true)}>
            {decide.isPending && decide.variables ? 'Se conectează…' : 'Permite accesul'}
          </Button>
          <Button
            type="button"
            variant="outline"
            disabled={busy}
            onClick={() => decide.mutate(false)}
          >
            Refuz
          </Button>
        </div>
      ) : (
        <Button
          type="button"
          variant="outline"
          disabled={busy}
          onClick={() => decide.mutate(false)}
        >
          Înapoi
        </Button>
      )}
    </div>
  )
}

export default function OAuthConsentPage() {
  const [params] = useSearchParams()
  const { user } = useAuth()
  const authorizationId = params.get('authorization_id') ?? ''
  const { data, error, isError, refetch, isFetching } = useQuery({
    queryKey: ['oauth-consent', user?.id, authorizationId],
    queryFn: () => getOAuthRequest(authorizationId),
    retry: false,
    staleTime: Infinity,
    refetchOnWindowFocus: false,
  })
  const redirectUrl = data?.kind === 'redirect' ? data.url : null

  useEffect(() => {
    if (redirectUrl) leaveTo(redirectUrl)
  }, [redirectUrl])

  if (isError) {
    const invalid = error instanceof OAuthConsentError && error.invalid
    return (
      <AuthLayout
        title={TITLE}
        footer={
          invalid ? (
            <Link
              to="/"
              className="text-primary min-h-touch-target inline-flex items-center font-semibold"
            >
              Mergi la pagina principală
            </Link>
          ) : undefined
        }
      >
        <StatusView
          state="error"
          className="py-6"
          title={error instanceof OAuthConsentError ? error.message : OAUTH_CONSENT_ERROR}
          onRetry={invalid ? undefined : () => void refetch()}
          retryLabel="Încearcă din nou"
          retrying={isFetching}
        />
      </AuthLayout>
    )
  }

  if (!data || data.kind === 'redirect') {
    return (
      <AuthLayout title={TITLE}>
        <StatusView state="loading" title="Se încarcă cererea de acces" rows={2} rowHeight={72} />
      </AuthLayout>
    )
  }

  return (
    <AuthLayout title={TITLE}>
      <ConsentView request={data} />
    </AuthLayout>
  )
}

import { AssistantInboxAccess } from './AssistantInboxAccess'
import { ASSISTANT_INBOX_LAUNCHED, separateAccess, inboxScope, inboxFields } from './inbox-notice'
import { Unlink } from 'lucide-react'
import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'

import {
  ASSISTANT_DISCONNECT_ERROR,
  disconnectAssistant,
  listConnectedAssistants,
  type ConnectedAssistant,
} from '@/api/oauth-grants'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { ConfirmDialog } from '@/components/ui/confirm-dialog'
import { StatusView } from '@/components/ui/status-view'
import { useAuth } from '@/lib/auth-context'
import { formatShortDate } from '@/lib/panel-date'
import { CONNECTED_ASSISTANTS_ID } from './section-id'

export default function ConnectedAssistantsSection() {
  const qc = useQueryClient()
  const { user } = useAuth()
  const queryKey = ['connected-assistants', user?.id ?? null] as const
  const [pending, setPending] = useState<ConnectedAssistant | null>(null)
  const assistants = useQuery({
    queryKey,
    queryFn: listConnectedAssistants,
    enabled: !!user,
  })
  const disconnect = useMutation({
    mutationFn: (assistant: ConnectedAssistant) => disconnectAssistant(assistant.clientId),
    onSuccess: async (_, assistant) => {
      setPending(null)
      toast.success(`${assistant.name} nu mai are acces la contul tău.`)
      await qc.invalidateQueries({ queryKey })
    },
    onError: (error) => {
      toast.error(error instanceof Error ? error.message : ASSISTANT_DISCONNECT_ERROR)
    },
  })

  return (
    <Card
      id={CONNECTED_ASSISTANTS_ID}
      tabIndex={-1}
      role="region"
      aria-labelledby="connected-assistants-heading"
      className="scroll-mt-20 gap-3 py-4 focus-visible:outline-2 focus-visible:outline-ring"
    >
      <CardContent className="space-y-3 px-4">
        <div className="space-y-1">
          <h2
            id="connected-assistants-heading"
            className="font-display text-lg font-bold text-foreground"
          >
            Asistenți conectați
          </h2>
          <p className="text-muted-foreground text-sm">
            Asistenții AI cărora le-ai dat acces la cont. Poți retrage accesul oricând.
          </p>
        </div>
        {assistants.isPending ? (
          <StatusView
            state="loading"
            title="Se încarcă asistenții conectați"
            rows={2}
            rowHeight={60}
          />
        ) : assistants.isError ? (
          <StatusView
            state="error"
            title={assistants.error.message}
            onRetry={() => void assistants.refetch()}
            retrying={assistants.isFetching}
            className="px-4 py-4"
          />
        ) : assistants.data.length === 0 ? (
          <StatusView
            state="empty"
            title="Niciun asistent conectat"
            text="Claude, ChatGPT sau alt asistent AI apare aici după ce îl conectezi. Ghidul vine curând la Ajutor."
            className="px-4 py-4"
          />
        ) : (
          <>
            {ASSISTANT_INBOX_LAUNCHED && (
              <div className="text-sm">
                <p>{separateAccess}</p>
                <details>
                  <summary className="cursor-pointer min-h-touch-target py-3 font-semibold text-primary">
                    Ce poate vedea și modifica?
                  </summary>
                  <p>{inboxScope}</p>
                  <p>{inboxFields}</p>
                </details>
                <p>Pentru a schimba accesul la notificări, apasă pe starea de lângă asistent.</p>
              </div>
            )}
            <ul className="divide-y rounded-xl border">
              {assistants.data.map((assistant) => (
                <li
                  key={JSON.stringify([
                    user?.id,
                    user?.role,
                    assistant.clientId,
                    assistant.connectedAt,
                  ])}
                  className="flex flex-wrap items-center gap-2 px-2 py-2"
                >
                  <div className="min-w-0 flex-1">
                    <p className="text-foreground truncate text-sm font-semibold">
                      {assistant.name}
                    </p>
                    {assistant.host ? (
                      <p className="text-muted-foreground truncate text-xs">{assistant.host}</p>
                    ) : null}
                    <p className="text-muted-foreground text-xs whitespace-nowrap">
                      <span className="sr-only">conectat </span>din{' '}
                      <time dateTime={assistant.connectedAt}>
                        {formatShortDate(assistant.connectedAt)}
                      </time>
                    </p>
                  </div>
                  {ASSISTANT_INBOX_LAUNCHED &&
                    user &&
                    (user.role === 'COACH' || user.role === 'CLUB') && (
                      <AssistantInboxAccess
                        assistant={assistant}
                        account={user.id}
                        role={user.role}
                      />
                    )}
                  <Button
                    type="button"
                    variant="outline"
                    className="shrink-0 px-3"
                    title="Deconectează"
                    aria-label={`Deconectează ${assistant.name}`}
                    onClick={() => setPending(assistant)}
                  >
                    <Unlink aria-hidden="true" className="size-4" />
                    <span className="hidden sm:inline">Deconectează</span>
                  </Button>
                </li>
              ))}
            </ul>
          </>
        )}
      </CardContent>
      <ConfirmDialog
        open={pending !== null}
        onOpenChange={(open) => {
          if (!open) setPending(null)
        }}
        title={`Deconectezi ${pending?.name ?? 'asistentul'}?`}
        description="Asistentul pierde imediat accesul la contul tău. Îl poți conecta din nou din aplicația lui."
        confirmLabel={disconnect.isPending ? 'Se deconectează…' : 'Deconectează'}
        destructive
        pending={disconnect.isPending}
        onConfirm={() => {
          if (pending) disconnect.mutate(pending)
        }}
      />
    </Card>
  )
}

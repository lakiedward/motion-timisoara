import { useState } from 'react'
import { useMutation, useQuery } from '@tanstack/react-query'
import { assistantInboxAccess, type ConnectedAssistant } from '@/api/oauth-grants'
import { Button } from '@/components/ui/button'
import { ConfirmDialog } from '@/components/ui/confirm-dialog'
import { inboxScope, inboxFields } from './inbox-notice'

export function AssistantInboxAccess({
  assistant,
  account,
  role,
}: {
  assistant: ConnectedAssistant
  account: string
  role: string
}) {
  const [target, setTarget] = useState<boolean | null>(null)
  const access = useQuery({
    queryKey: ['assistant-inbox', account, role, assistant.clientId, assistant.connectedAt],
    queryFn: () => assistantInboxAccess(assistant),
    retry: false,
    staleTime: 0,
    gcTime: 0,
    refetchOnMount: 'always',
  })
  const change = useMutation({
    networkMode: 'always',
    mutationFn: async (next: boolean) => {
      await assistantInboxAccess(assistant, next)
      const checked = await access.refetch()
      if (checked.isError || checked.data !== next) throw new Error('Modificare neconfirmată')
    },
    onSuccess: () => setTarget(null),
    onError: () => {
      setTarget(null)
      void access.refetch()
    },
  })
  const name = assistant.name
  if (access.isError)
    return (
      <Button
        type="button"
        variant="outline"
        aria-label={'Reverifică accesul la notificări pentru ' + name}
        onClick={() => void access.refetch()}
      >
        Reverifică
      </Button>
    )
  if (access.isPending || !access.isFetchedAfterMount)
    return (
      <span role="status" className="text-xs">
        Se verifică…
      </span>
    )
  const active = access.data
  const label = active ? 'Acces permis' : 'Acces oprit'
  return (
    <>
      <Button
        type="button"
        variant="outline"
        disabled={change.isPending || access.isFetching}
        aria-label={label + ' la notificări pentru ' + name}
        onClick={() => {
          change.reset()
          setTarget(!active)
        }}
      >
        {change.isPending ? 'Se salvează…' : label}
      </Button>
      {change.isError && (
        <span className="basis-full text-sm text-destructive" role="alert">
          Nu am putut confirma modificarea pentru {name}. Verifică starea accesului.
        </span>
      )}
      <ConfirmDialog
        open={target !== null && target !== active}
        onOpenChange={() => setTarget(null)}
        pending={change.isPending}
        confirmDisabled={access.isFetching}
        title="Acces la notificări"
        description={
          <span className="block max-h-[48dvh] overflow-y-auto break-words" tabIndex={0}>
            <strong className="block break-all">{name}</strong>
            {target ? (
              <>
                {inboxScope} {inboxFields}
              </>
            ) : (
              'Asistentul rămâne conectat, dar nu va mai putea vedea sau marca notificări ca citite.'
            )}
          </span>
        }
        confirmLabel={target ? 'Permite accesul la notificări' : 'Oprește accesul la notificări'}
        onConfirm={() => {
          if (target !== null && target !== active) change.mutate(target)
        }}
      />
    </>
  )
}

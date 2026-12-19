import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'

import type { Child } from '@/api/account'
import {
  CHILD_DELETION_ERROR,
  ChildDeletionChangedError,
  ChildPaymentBusyError,
  deleteChildProfile,
  getChildDeletionPreview,
  isMissingChild,
  removeChildPhoto,
  type ChildDeletionPreview,
} from '@/api/child-deletion'
import { Button } from '@/components/ui/button'
import { ConfirmDialog } from '@/components/ui/confirm-dialog'
import { isOffline, OFFLINE_ERROR } from '@/lib/connection'

const DELETED = 'Profilul copilului a fost șters.'
const IRREVERSIBLE = 'Acțiunea nu se poate anula.'
const unconfirmed = new Set<string>()
const wasOffline = (error: unknown) => error instanceof Error && error.message === OFFLINE_ERROR

export function ChildDeleteDialog({ child, onClose }: { child: Child; onClose: () => void }) {
  const qc = useQueryClient()
  const preview = useQuery({
    queryKey: ['child-deletion', child.id],
    queryFn: async () => {
      const seen = await getChildDeletionPreview(child.id)
      unconfirmed.delete(child.id)
      return seen
    },
    gcTime: 0,
    staleTime: 0,
    refetchOnWindowFocus: false,
    retry: false,
    networkMode: 'always',
  })
  const offline = wasOffline(preview.error)
  const ready = preview.isSuccess && !preview.isFetching ? preview.data : null

  function finish(message: string) {
    unconfirmed.delete(child.id)
    void qc.invalidateQueries({ queryKey: ['children'] })
    void qc.invalidateQueries({ queryKey: ['enrollments'] })
    void qc.invalidateQueries({ queryKey: ['child-health-pending'] })
    toast.success(message)
    onClose()
  }

  async function reread() {
    const { error, isSuccess } = await preview.refetch()
    if (unconfirmed.has(child.id) && isMissingChild(error)) {
      void removeChildPhoto(child)
      finish(DELETED)
    }
    return isSuccess
  }

  const remove = useMutation({
    networkMode: 'always',
    mutationFn: (seen: ChildDeletionPreview) => {
      if (!isOffline()) unconfirmed.add(child.id)
      return deleteChildProfile(child, seen)
    },
    onSuccess: (mode) =>
      finish(
        mode === 'anonymized'
          ? 'Profilul a fost șters. Evidențele păstrate nu mai conțin numele copilului.'
          : DELETED,
      ),
    onError: async (error) => {
      const changed = error instanceof ChildDeletionChangedError
      const busy = error instanceof ChildPaymentBusyError
      if (changed || busy) unconfirmed.delete(child.id)
      if (changed || busy || wasOffline(error)) toast.error(error.message)
      if (busy || wasOffline(error)) return
      void qc.invalidateQueries({ queryKey: ['children'] })
      const kept = await reread()
      if (kept && !changed) toast.error(CHILD_DELETION_ERROR)
    },
  })

  return (
    <ConfirmDialog
      open
      onOpenChange={(open) => !open && onClose()}
      title={`Ștergi profilul lui ${child.name}?`}
      confirmLabel="Șterge profilul"
      cancelLabel="Renunță"
      destructive
      pending={remove.isPending}
      confirmDisabled={!ready}
      onConfirm={() => ready && remove.mutate(ready)}
    >
      {ready ? (
        <DeletionConsequences name={child.name} preview={ready} />
      ) : preview.isError && !preview.isFetching ? (
        <div role="alert" className="bg-destructive/10 grid gap-3 rounded-md p-3 text-sm">
          <p className="text-destructive">
            {offline ? 'Nu ai internet. ' : ''}
            {unconfirmed.has(child.id)
              ? 'Nu am putut verifica dacă profilul a fost șters. '
              : 'Nu am putut verifica înscrierile și plățile copilului. Nu am șters nimic. '}
            {offline ? 'Conectează-te și încearcă din nou.' : 'Încearcă din nou.'}
          </p>
          <Button type="button" variant="outline" onClick={() => void reread()}>
            Reîncearcă
          </Button>
        </div>
      ) : (
        <p role="status" className="text-muted-foreground text-sm">
          Verificăm înscrierile și plățile copilului…
        </p>
      )}
    </ConfirmDialog>
  )
}

function DeletionConsequences({ name, preview }: { name: string; preview: ChildDeletionPreview }) {
  const offers = [...new Set(preview.activeEnrollments.map((row) => row.title))].join(', ')

  if (!preview.hasHistory) {
    return (
      <p className="text-muted-foreground text-sm">
        {offers
          ? `Ștergem profilul, toate datele copilului și înscrierile neplătite: ${offers}. `
          : 'Ștergem profilul și toate datele copilului. '}
        {IRREVERSIBLE}
      </p>
    )
  }

  return (
    <div className="grid max-h-[50dvh] gap-3 overflow-y-auto text-sm" tabIndex={0}>
      {offers || preview.cardPaymentPending ? (
        <div role="alert" className="bg-destructive/10 text-destructive grid gap-2 rounded-md p-3">
          {offers ? (
            <p>
              {name} are înscrieri active: {offers}. Le anulăm. Banii plătiți nu se restituie
              automat. Vorbește cu organizatorul înainte să ștergi profilul.
            </p>
          ) : null}
          {preview.cardPaymentPending ? (
            <p>
              O plată cu cardul este în curs. Dacă se finalizează, scrie-ne din pagina de contact ca
              să stabilim restituirea.
            </p>
          ) : null}
        </div>
      ) : null}
      <div className="text-muted-foreground grid gap-2">
        <p>
          Profilul dispare din cont și ștergem datele personale ale copilului: numele, contactele,
          poza, acordurile și datele de sănătate. Din data nașterii păstrăm doar anul.
        </p>
        <p>
          Plățile, restituirile, înscrierile, prezența și rezultatele rămân, fără numele copilului.
          Le păstrăm pentru evidența plăților și ca să putem răspunde la o reclamație.
        </p>
        <p>{IRREVERSIBLE}</p>
      </div>
    </div>
  )
}

import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useQueryClient } from '@tanstack/react-query'
import { Trash2 } from 'lucide-react'
import { toast } from 'sonner'

import {
  ACCOUNT_DELETION_ERROR,
  AccountDeletionError,
  deleteMyAccount,
  signOutDeletedAccount,
} from '@/api/account-deletion'
import { FormSection } from '@/components/FormSection'
import { Button } from '@/components/ui/button'
import { ConfirmDialog } from '@/components/ui/confirm-dialog'
import { DeletionLists } from './DeletionLists'
import { useDeletionSummary } from './useDeletionSummary'
import { Checkbox } from '@/components/ui/checkbox'

export function DeleteAccountSection({ userId }: { userId: string }) {
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const [open, setOpen] = useState(false)
  const [understood, setUnderstood] = useState(false)
  const [pending, setPending] = useState(false)
  const summary = useDeletionSummary(userId, open)

  const onDelete = async () => {
    setPending(true)
    try {
      await deleteMyAccount(userId)
      navigate('/', { replace: true })
      await signOutDeletedAccount()
      queryClient.clear()
      toast.success('Contul tău a fost șters.')
    } catch (error) {
      toast.error(error instanceof AccountDeletionError ? error.message : ACCOUNT_DELETION_ERROR)
      setPending(false)
    }
  }

  return (
    <FormSection
      id="sterge-contul"
      title="Ștergerea contului"
      description="Îți ștergem contul și datele copiilor. Acțiunea nu se poate anula."
    >
      <Button
        type="button"
        variant="outline"
        className="min-h-touch-target text-destructive hover:text-destructive"
        onClick={() => {
          setUnderstood(false)
          setOpen(true)
        }}
      >
        <Trash2 aria-hidden="true" />
        Șterge contul
      </Button>
      <ConfirmDialog
        open={open}
        onOpenChange={setOpen}
        title="Ștergi contul definitiv?"
        description="Te deconectăm imediat și nu mai poți intra cu acest cont."
        confirmLabel={pending ? 'Se șterge…' : 'Șterge contul'}
        destructive
        pending={pending}
        confirmDisabled={!understood || summary.loading}
        onConfirm={() => void onDelete()}
      >
        <div
          tabIndex={0}
          role="region"
          aria-label="Ce se șterge și ce păstrăm"
          className="focus-visible:outline-ring max-h-[40dvh] overflow-y-auto rounded-md focus-visible:outline-2"
        >
          <DeletionLists />
        </div>
        {summary.activeCount ? (
          <p role="alert" className="bg-destructive/10 text-destructive rounded-md p-3 text-sm">
            {summary.activeCount === 1
              ? 'Ai o înscriere activă. Se anulează'
              : `Ai ${summary.activeCount} înscrieri active. Se anulează`}
            , iar ședințele plătite nu se rambursează automat. Vorbește cu clubul înainte.
          </p>
        ) : null}
        {summary.moneyToRecover || summary.paidActiveDeposit ? (
          <p role="alert" className="bg-destructive/10 text-destructive rounded-md p-3 text-sm">
            {summary.paidActiveDeposit && summary.moneyToRecover
              ? 'Ai de recuperat bani pentru o înscriere anulată la tabără. Ai plătit și pentru o înscriere încă valabilă: se anulează odată cu contul, iar banii nu se restituie automat. '
              : summary.paidActiveDeposit
                ? 'Ai plătit pentru o înscriere la tabără. Odată cu contul se anulează și înscrierea, iar banii nu se restituie automat. '
                : 'Ai de recuperat bani pentru o înscriere la tabără. '}
            După ștergerea contului nu mai avem numele, emailul și telefonul din cont ca să te
            contactăm. Stabilește restituirea cu organizatorul înainte să ștergi contul.
          </p>
        ) : null}
        {summary.checkFailed ? (
          <div role="alert" className="bg-destructive/10 grid gap-2 rounded-md p-3 text-sm">
            <p className="text-destructive">
              Nu am putut verifica dacă ai înscrieri active sau bani de recuperat. Încearcă din nou
              înainte să ștergi contul: după ștergere nu mai avem numele, emailul și telefonul din
              cont ca să te contactăm.
            </p>
            <Button
              type="button"
              variant="outline"
              className="min-h-touch-target"
              disabled={pending}
              onClick={summary.retry}
            >
              Reîncearcă
            </Button>
          </div>
        ) : null}
        <label className="flex min-h-touch-target cursor-pointer items-center gap-3 text-sm">
          <Checkbox
            checked={understood}
            disabled={pending}
            onChange={(e) => setUnderstood(e.target.checked)}
          />
          <span>Am înțeles că ștergerea este definitivă.</span>
        </label>
      </ConfirmDialog>
    </FormSection>
  )
}

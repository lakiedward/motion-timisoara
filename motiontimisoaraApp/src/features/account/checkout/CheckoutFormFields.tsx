import { useId, useState } from 'react'
import { AlertCircle, Loader2, Plus } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Field as FormField } from '@/components/ui/field'
import { cn } from '@/lib/utils'
import type { AdultValidation, ChildValidation } from '@/api/checkout'
import { childAge, type Child } from '@/api/account'
import { Checkbox } from '@/components/ui/checkbox'

export function Field({
  label,
  value,
  onChange,
  type = 'text',
  autoComplete,
}: {
  label: string
  value: string
  onChange: (v: string) => void
  type?: string
  autoComplete?: string
}) {
  const id = useId()
  return (
    <FormField
      id={id}
      label={label}
      type={type}
      autoComplete={autoComplete}
      value={value}
      onChange={(e) => onChange(e.target.value)}
    />
  )
}

export function AddChildInline({
  onAdd,
  pending,
}: {
  onAdd: (v: { name: string; birth_date: string }, onSaved: () => void) => void
  pending: boolean
}) {
  const [open, setOpen] = useState(false)
  const [name, setName] = useState('')
  const [birthDate, setBirthDate] = useState('')

  if (!open) {
    return (
      <Button variant="outline" onClick={() => setOpen(true)} className="w-full">
        <Plus className="mr-2 size-4" /> Adaugă copil
      </Button>
    )
  }

  return (
    <div className="bg-card space-y-3 rounded-xl border p-5">
      <Field label="Nume" value={name} onChange={setName} />
      <Field label="Data nașterii" type="date" value={birthDate} onChange={setBirthDate} />
      <div className="flex gap-2">
        <Button
          disabled={pending || name.trim().length < 2 || !birthDate}
          onClick={() =>
            onAdd({ name: name.trim(), birth_date: birthDate }, () => {
              setName('')
              setBirthDate('')
              setOpen(false)
            })
          }
        >
          {pending && <Loader2 className="mr-2 size-4 animate-spin" />}
          Salvează
        </Button>
        <Button variant="outline" onClick={() => setOpen(false)}>
          Anulează
        </Button>
      </div>
    </div>
  )
}

export function CheckoutAdultRow({
  adult,
  includeSelf,
  onToggle,
}: {
  adult: AdultValidation
  includeSelf: boolean
  onToggle: (next: boolean) => void
}) {
  const blocked = adult.eligible === false
  return (
    <label
      className={cn(
        'bg-card hover:border-primary/60 flex cursor-pointer items-center gap-3 rounded-xl border p-4 transition-colors',
        includeSelf && !blocked && 'border-primary',
        blocked && 'cursor-not-allowed opacity-60',
      )}
    >
      <Checkbox
        data-deposit={(adult.depositAmount ?? 0) > 0 || undefined}
        checked={includeSelf && !blocked}
        disabled={blocked}
        onChange={(e) => onToggle(e.target.checked)}
      />
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-2">
          <span className="font-semibold">{adult.name}</span>
          <Badge variant="outline">Adult</Badge>
          {(adult.depositAmount ?? 0) > 0 && <Badge variant="outline">Cu avans</Badge>}
          {adult.severity === 'error' && <Badge variant="destructive">Nu poate</Badge>}
          {adult.severity === 'warning' && <Badge variant="outline">Atenție</Badge>}
          {adult.eligible && !adult.severity && <Badge variant="success">Poate participa</Badge>}
        </div>
        <p className="text-muted-foreground mt-1 text-sm">Mă înscriu și eu</p>
        {adult.reason && (
          <p className="text-muted-foreground mt-1 flex items-start gap-1 text-sm">
            <AlertCircle className="mt-0.5 size-3.5 shrink-0" />
            {adult.reason}
          </p>
        )}
      </div>
    </label>
  )
}

export function CheckoutChildRow({
  child,
  verdict,
  checked,
  onToggle,
}: {
  child: Child
  verdict: ChildValidation | undefined
  checked: boolean
  onToggle: (next: boolean) => void
}) {
  const blocked = verdict?.eligible === false
  return (
    <label
      className={cn(
        'bg-card hover:border-primary/60 flex cursor-pointer items-center gap-3 rounded-xl border p-4 transition-colors',
        checked && 'border-primary',
        blocked && 'cursor-not-allowed opacity-60',
      )}
    >
      <Checkbox
        data-deposit={(verdict?.depositAmount ?? 0) > 0 || undefined}
        checked={checked}
        disabled={blocked}
        onChange={(e) => onToggle(e.target.checked)}
      />
      <span
        aria-hidden="true"
        className="bg-primary/10 text-primary grid size-10 shrink-0 place-items-center rounded-full font-bold"
      >
        {child.name.charAt(0)}
      </span>
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-2">
          <span className="font-semibold">{child.name}</span>
          <span className="text-muted-foreground text-sm">{childAge(child.birth_date)} ani</span>
          {(verdict?.depositAmount ?? 0) > 0 && <Badge variant="outline">Cu avans</Badge>}
          {verdict?.severity === 'error' && <Badge variant="destructive">Nu poate</Badge>}
          {verdict?.severity === 'warning' && <Badge variant="outline">Atenție</Badge>}
          {verdict && !verdict.severity && <Badge variant="success">Poate participa</Badge>}
        </div>
        {verdict?.reason && (
          <p className="text-muted-foreground mt-1 flex items-start gap-1 text-sm">
            <AlertCircle className="mt-0.5 size-3.5 shrink-0" />
            {verdict.reason}
          </p>
        )}
      </div>
    </label>
  )
}

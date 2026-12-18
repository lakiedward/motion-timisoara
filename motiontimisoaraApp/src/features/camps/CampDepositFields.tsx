import { Textarea } from '@/components/ui/textarea'
import { keys, questions } from './terms/deposit-terms'
import { useWatch, type Control, type UseFormRegister, type FieldErrors } from 'react-hook-form'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import type { Values } from './camp-form-schema'
export function CampDepositFields({
  control,
  register,
  errors,
}: {
  control: Control<Values>
  register: UseFormRegister<Values>
  errors: FieldErrors<Values>
}) {
  const [mode, currency] = useWatch({ control, name: ['depositMode', 'currency'] })
  const fixed = mode === 'FIXED'
  return (
    <fieldset className="bg-card space-y-2 rounded-xl border p-4">
      <legend className="font-semibold">Avans per participant plătitor</legend>
      <div className="flex flex-wrap gap-x-4 text-sm">
        {(['OFF', 'FIXED', 'PERCENT'] as const).map((m, i) => (
          <label key={m} className="flex min-h-touch-target items-center gap-2">
            <input type="radio" className="accent-primary" value={m} {...register('depositMode')} />
            {['Fără avans', 'Sumă fixă', 'Procent'][i]}
          </label>
        ))}
      </div>
      {mode && mode !== 'OFF' && (
        <>
          <Label htmlFor="deposit">Avans ({fixed ? currency : '%'})</Label>
          <Input
            id="deposit"
            inputMode={fixed ? 'decimal' : 'numeric'}
            {...register('depositInput')}
            aria-invalid={!!errors.depositInput}
            aria-describedby="deposit-info"
          />
          <div id="deposit-info" className="text-sm">
            {errors.depositInput && (
              <p role="alert" className="text-destructive">
                {errors.depositInput.message}
              </p>
            )}
            Doar cash, în două tranșe. Participanții gratuiți nu plătesc avans. Modificările se
            aplică înscrierilor noi.
          </div>
          <details className="text-sm">
            <summary className="min-h-touch-target cursor-pointer py-3 font-semibold">
              Condițiile avansului (opțional)
            </summary>
            <p id="terms-help">
              Dacă reții o parte din avans, scrie cât și de ce. Suma trebuie să fie proporțională cu
              costurile tale. Dacă anulezi tu tabăra, restitui tot. Nu scrie nume de persoane.
            </p>
            {keys.map((k) => (
              <div key={k} className="mt-3 space-y-1">
                <Label htmlFor={k}>{questions[k]}</Label>
                <Textarea
                  rows={2}
                  id={k}
                  maxLength={2000}
                  aria-describedby="terms-help"
                  {...register(('depositTerms.' + k) as `depositTerms.${typeof k}`)}
                />
                {errors.depositTerms?.[k] && <p role="alert">{errors.depositTerms[k]?.message}</p>}
              </div>
            ))}
          </details>
        </>
      )}
    </fieldset>
  )
}

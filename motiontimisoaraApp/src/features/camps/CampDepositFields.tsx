import { useState } from 'react'
import { Textarea } from '@/components/ui/textarea'
import {
  MONEY_ANSWER_LIMIT,
  isMoneyKey,
  keys,
  questions,
  type DepositTerms,
} from './terms/deposit-terms'
import { DepositAnswers } from './terms/DepositTermsPanel'
import { useWatch, type Control, type UseFormRegister, type FieldErrors } from 'react-hook-form'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import type { Values } from './camp-form-schema'
function CharactersLeft({ id, text }: { id: string; text?: string }) {
  const left = MONEY_ANSWER_LIMIT - (text?.trim().length ?? 0)
  return (
    <p id={id} className="text-muted-foreground text-xs tabular-nums">
      {left >= 0
        ? `Mai ai ${left} din ${MONEY_ANSWER_LIMIT} de caractere.`
        : `Cu ${-left} peste limita de ${MONEY_ANSWER_LIMIT} de caractere.`}
    </p>
  )
}
export function CampDepositFields({
  control,
  register,
  errors,
  termsConflict,
}: {
  control: Control<Values>
  register: UseFormRegister<Values>
  errors: FieldErrors<Values>
  termsConflict?: DepositTerms
}) {
  const [mode, currency, terms] = useWatch({
    control,
    name: ['depositMode', 'currency', 'depositTerms'],
  })
  const [unfolded, unfold] = useState(false)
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
          {termsConflict && (
            <div role="alert" className="bg-destructive/10 space-y-2 rounded-md p-3 text-sm">
              <p className="text-destructive">
                Altcineva a schimbat condițiile avansului între timp. Am păstrat ce ai scris.
                Compară și salvează din nou: textul tău îl înlocuiește pe cel de mai jos.
              </p>
              {Object.keys(termsConflict).length ? (
                <DepositAnswers terms={termsConflict} />
              ) : (
                <p>Acum nu este salvată nicio condiție.</p>
              )}
            </div>
          )}
          <details
            className="text-sm"
            open={unfolded || !!errors.depositTerms || !!termsConflict}
            onToggle={(e) => unfold(e.currentTarget.open)}
          >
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
                  maxLength={isMoneyKey(k) ? undefined : 2000}
                  aria-invalid={!!errors.depositTerms?.[k]}
                  aria-describedby={
                    isMoneyKey(k) ? `terms-help ${k}-left` : 'terms-help other-help'
                  }
                  {...register(('depositTerms.' + k) as `depositTerms.${typeof k}`)}
                />
                {isMoneyKey(k) && <CharactersLeft id={k + '-left'} text={terms?.[k]} />}
                {errors.depositTerms?.[k] && (
                  <p role="alert" className="text-destructive">
                    {errors.depositTerms[k]?.message}
                  </p>
                )}
                {k === 'nonpayment' && (
                  <p id="other-help" className="text-muted-foreground">
                    Sumele reținute și regulile de restituire le scrii doar la următoarele două
                    întrebări. Participantul le vede întregi înainte să accepte.
                  </p>
                )}
              </div>
            ))}
          </details>
        </>
      )}
    </fieldset>
  )
}

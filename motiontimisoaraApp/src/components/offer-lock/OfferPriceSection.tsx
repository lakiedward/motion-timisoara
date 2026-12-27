import type { ComponentProps } from 'react'
import type { UseFormRegisterReturn } from 'react-hook-form'

import { FormSection, RequiredMark } from '@/components/FormSection'
import { OfferCurrencyFields } from '@/components/OfferCurrencyFields'
import { FieldMessage, fieldDescription } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { OfferLockNote } from './OfferLockNotes'
import type { OfferLock } from './useOfferLock'

export function OfferPriceSection({
  description,
  label,
  priceField,
  error,
  lock,
  savedRate,
  ...currencyProps
}: Pick<ComponentProps<typeof OfferCurrencyFields>, 'currency' | 'currencyField' | 'setValue'> & {
  description: string
  label: string
  priceField: UseFormRegisterReturn
  error?: string
  lock: OfferLock
  savedRate?: number | null
}) {
  const id = priceField.name
  return (
    <FormSection title="Preț" description={description}>
      <OfferCurrencyFields
        {...currencyProps}
        disabled={lock.locked}
        savedRate={lock.locked ? (savedRate ?? null) : undefined}
      />
      <div className="space-y-1.5 sm:max-w-[calc(50%-0.5rem)]">
        <Label htmlFor={id}>
          {label} ({currencyProps.currency === 'EUR' ? 'EUR' : 'lei'}) <RequiredMark />
        </Label>
        <Input
          id={id}
          type="number"
          step="0.01"
          required
          {...priceField}
          aria-invalid={!!error}
          aria-describedby={
            [lock.priceNote && 'pret-blocat', fieldDescription(id, undefined, error)]
              .filter(Boolean)
              .join(' ') || undefined
          }
          disabled={lock.locked}
        />
        <OfferLockNote id="pret-blocat" text={lock.priceNote} />
        <FieldMessage id={id} error={error} />
      </div>
    </FormSection>
  )
}

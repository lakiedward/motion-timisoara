import type { UseFormRegisterReturn } from 'react-hook-form'

import { FieldMessage, fieldDescription } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'

export function CapacityField({
  className,
  error,
  ...registration
}: UseFormRegisterReturn & { className: string; error?: string }) {
  return (
    <div className={className}>
      <Label htmlFor="capacity">Capacitate</Label>
      <Input
        id="capacity"
        type="number"
        aria-invalid={!!error}
        aria-describedby={['capacitate-hint', fieldDescription('capacity', undefined, error)]
          .filter(Boolean)
          .join(' ')}
        {...registration}
      />
      <FieldMessage id="capacity" error={error} />
      <p id="capacitate-hint" className="text-muted-foreground text-sm">
        Lasă gol dacă nu ai limită.
      </p>
    </div>
  )
}

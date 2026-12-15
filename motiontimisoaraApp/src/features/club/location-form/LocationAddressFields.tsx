import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { formSelectMenuClassName } from '@/components/ui/field-styles'
import { SelectMenu } from '@/components/ui/select-menu'
import { countryOptions, ROMANIA } from '@/lib/geography/countries'
import { citiesForCounty, romanianCounties } from '@/lib/geography/romanian-places'

type Props = {
  /** ISO code; România when omitted. */
  country?: string
  county: string
  city: string
  onCountryChange?: (country: string) => void
  onCountyChange: (county: string) => void
  onCityChange: (city: string) => void
}

export default function LocationAddressFields({
  country = ROMANIA,
  county,
  city,
  onCountryChange,
  onCountyChange,
  onCityChange,
}: Props) {
  const abroad = country !== ROMANIA
  const counties =
    county && !romanianCounties.includes(county) ? [county, ...romanianCounties] : romanianCounties
  return (
    <div className="grid gap-4 sm:grid-cols-2">
      {onCountryChange && (
        <div className="space-y-1.5 sm:col-span-2">
          <Label htmlFor="country">Țară</Label>
          <SelectMenu
            className={formSelectMenuClassName}
            id="country"
            value={country}
            onValueChange={onCountryChange}
            searchable
            searchPlaceholder="Caută țara"
            options={countryOptions}
            aria-describedby={abroad ? 'country-hint' : undefined}
          />
          {abroad && (
            <p id="country-hint" className="text-muted-foreground text-xs">
              Scrie regiunea și orașul sau caută locul la „Adresă”, mai jos.
            </p>
          )}
        </div>
      )}
      <div className="space-y-1.5">
        <Label htmlFor="county">{abroad ? 'Regiune' : 'Județ / regiune'}</Label>
        {abroad ? (
          <Input
            id="county"
            className="h-touch-target lg:h-9"
            autoComplete="address-level1"
            placeholder="De exemplu, Salzburg"
            value={county}
            onChange={(event) => onCountyChange(event.target.value)}
          />
        ) : (
          <SelectMenu
            className={formSelectMenuClassName}
            id="county"
            value={county}
            onValueChange={onCountyChange}
            searchable
            searchPlaceholder="Caută județul"
            emptyLabel="Alege județul sau regiunea"
            options={counties.map((name) => ({ value: name, label: name }))}
          />
        )}
      </div>
      <div className="space-y-1.5">
        <Label htmlFor="city">Oraș</Label>
        {abroad ? (
          <Input
            id="city"
            className="h-touch-target lg:h-9"
            autoComplete="address-level2"
            placeholder="De exemplu, Radstadt"
            value={city}
            onChange={(event) => onCityChange(event.target.value)}
          />
        ) : (
          <SelectMenu
            className={formSelectMenuClassName}
            id="city"
            value={city}
            disabled={!county && !city}
            onValueChange={onCityChange}
            searchable
            searchPlaceholder="Caută orașul"
            emptyLabel={county ? 'Alege orașul sau localitatea' : 'Alege întâi județul'}
            options={citiesForCounty(county, city).map((name) => ({ value: name, label: name }))}
          />
        )}
      </div>
    </div>
  )
}

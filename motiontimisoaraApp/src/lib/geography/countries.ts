export const ROMANIA = 'RO'

// ISO 3166-1 alpha-2 codes of the countries an organizer can choose for a location.
const CODES =
  'AD AE AF AG AL AM AO AR AT AU AZ BA BB BD BE BF BG BH BI BJ BN BO BR BS BT BW BY BZ CA CD CF CG CH CI CL CM CN CO CR CU CV CY CZ DE DJ DK DM DO DZ EC EE EG ER ES ET FI FJ FM FR GA GB GD GE GH GM GN GQ GR GT GW GY HN HR HT HU ID IE IL IN IQ IR IS IT JM JO JP KE KG KH KI KM KN KP KR KW KZ LA LB LC LI LK LR LS LT LU LV LY MA MC MD ME MG MH MK ML MM MN MR MT MU MV MW MX MY MZ NA NE NG NI NL NO NP NR NZ OM PA PE PG PH PK PL PS PT PW PY QA RO RS RU RW SA SB SC SD SE SG SI SK SL SM SN SO SR SS ST SV SY SZ TD TG TH TJ TL TM TN TO TR TT TV TW TZ UA UG US UY UZ VA VC VE VN VU WS XK YE ZA ZM ZW'.split(
    ' ',
  )

function displayNames(): Intl.DisplayNames | null {
  try {
    return new Intl.DisplayNames(['ro'], { type: 'region' })
  } catch {
    return null
  }
}

const names = displayNames()

export function isCountryCode(value: unknown): value is string {
  return typeof value === 'string' && /^[A-Z]{2}$/.test(value)
}

export function countryName(code: string | null | undefined): string {
  const value = (code ?? ROMANIA).toUpperCase()
  if (value === 'XK') return 'Kosovo'
  return names?.of(value) ?? value
}

/** România first, then every other country alphabetically by its Romanian name. */
export const countryOptions: { value: string; label: string }[] = [
  { value: ROMANIA, label: countryName(ROMANIA) },
  ...CODES.filter((code) => code !== ROMANIA)
    .map((code) => ({ value: code, label: countryName(code) }))
    .sort((a, b) => a.label.localeCompare(b.label, 'ro')),
]

/** Normalizes a geocoder country code; unknown or missing codes return null. */
export function countryFromGeocoder(code: string | null | undefined): string | null {
  const value = code?.trim().toUpperCase()
  return value && isCountryCode(value) ? value : null
}

/** "Radstadt, Salzburg, Austria" for a location abroad; null for Romania. */
export function foreignPlace(location: {
  country?: string | null
  city?: string | null
  county?: string | null
}): string | null {
  const country = location.country?.toUpperCase() ?? ROMANIA
  if (country === ROMANIA) return null
  return [location.city?.trim(), location.county?.trim(), countryName(country)]
    .filter(Boolean)
    .join(', ')
}

/** Address hint for a location: unchanged in Romania, with city, region and country abroad. */
export function locationHint(
  location:
    | {
        address?: string | null
        country?: string | null
        city?: string | null
        county?: string | null
      }
    | null
    | undefined,
): string | undefined {
  if (!location) return undefined
  return [location.address?.trim(), foreignPlace(location)].filter(Boolean).join(', ') || undefined
}

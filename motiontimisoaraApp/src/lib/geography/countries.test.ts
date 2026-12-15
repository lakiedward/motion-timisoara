import { expect, test } from 'vitest'
import {
  countryFromGeocoder,
  countryName,
  countryOptions,
  foreignPlace,
  locationHint,
} from './countries'

test('România is the first and default country, the rest are alphabetical in Romanian', () => {
  expect(countryOptions[0]).toEqual({ value: 'RO', label: 'România' })
  expect(countryOptions.find((option) => option.value === 'AT')?.label).toBe('Austria')
  const rest = countryOptions.slice(1).map((option) => option.label)
  expect(rest).toEqual([...rest].sort((a, b) => a.localeCompare(b, 'ro')))
  expect(new Set(countryOptions.map((option) => option.value)).size).toBe(countryOptions.length)
})

test('geocoder codes are normalized and unknown codes are ignored', () => {
  expect(countryFromGeocoder('at')).toBe('AT')
  expect(countryFromGeocoder(undefined)).toBeNull()
  expect(countryFromGeocoder('AUT')).toBeNull()
  expect(countryName(null)).toBe('România')
})

test('Romanian addresses stay as they were, places abroad get city, region and country', () => {
  const romanian = { address: 'Str. Audit 1', city: 'Timișoara', county: 'Timiș', country: 'RO' }
  expect(foreignPlace(romanian)).toBeNull()
  expect(locationHint(romanian)).toBe('Str. Audit 1')
  expect(locationHint({ ...romanian, country: undefined })).toBe('Str. Audit 1')
  expect(locationHint({ address: null, city: 'Timișoara' })).toBeUndefined()
  const radstadt = {
    address: 'Bauhofstraße 1',
    city: 'Radstadt',
    county: 'Salzburg',
    country: 'AT',
  }
  expect(locationHint(radstadt)).toBe('Bauhofstraße 1, Radstadt, Salzburg, Austria')
  expect(locationHint({ ...radstadt, address: null })).toBe('Radstadt, Salzburg, Austria')
})

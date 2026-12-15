import { expect, test } from 'vitest'

import type { AdminLocation } from '@/api/locations/admin-locations'
import {
  NO_LOCATION_FILTERS,
  countLocations,
  filterLocations,
  groupByOrganizer,
  hasLocationFilters,
  locationStatusCounts,
  organizerOf,
} from './location-overview'

function loc(p: Partial<AdminLocation> & { id: string; name: string }): AdminLocation {
  return {
    country: 'RO',
    address: 'Str. Paris 3',
    city: 'Timișoara',
    county: 'Timiș',
    capacity: null,
    description: null,
    fts: null,
    lat: 45.75,
    lng: 21.22,
    type: 'POOL',
    is_active: true,
    club_id: null,
    created_by_user_id: null,
    club: null,
    creator: null,
    courseCount: 0,
    usedBy: [],
    ...p,
  }
}

const delfin = { id: 'c1', name: 'Clubul Delfinul' }
const ana = { id: 'u1', name: 'Ana Rusu' }
const all = [
  loc({ id: '1', name: 'Bazin Neptun', club_id: 'c1', club: delfin, courseCount: 2 }),
  loc({ id: '2', name: 'Arena', club_id: 'c1', club: delfin, is_active: false }),
  loc({ id: '3', name: 'Parcul Rozelor', created_by_user_id: 'u1', creator: ana, courseCount: 1 }),
  loc({
    id: '4',
    name: 'Sala Polivalentă',
    address: 'Bd. Take Ionescu 10',
    usedBy: ['Ana Rusu', 'Clubul Ștrand'],
  }),
]

test('organizerOf names club, coach and shared owners', () => {
  expect(organizerOf(all[0])).toEqual({ key: 'club:c1', kind: 'club', name: 'Clubul Delfinul' })
  expect(organizerOf(all[2])).toEqual({ key: 'coach:u1', kind: 'coach', name: 'Ana Rusu' })
  expect(organizerOf(all[3])).toEqual({ key: 'shared', kind: 'shared', name: 'Locații comune' })
})

test('filters by status and diacritic-insensitive query over organizer name', () => {
  expect(filterLocations(all, NO_LOCATION_FILTERS).map((l) => l.id)).toEqual(['1', '3', '4'])
  expect(filterLocations(all, { status: 'all', query: 'delfinul' })).toHaveLength(2)
  expect(filterLocations(all, { status: 'all', query: 'polivalenta' })).toHaveLength(1)
  expect(filterLocations(all, { status: 'all', query: 'strand' }).map((l) => l.id)).toEqual(['4'])
  expect(filterLocations(all, { status: 'all', query: 'take ionescu' })).toHaveLength(1)
})

test('groups visible locations by organizer, clubs first, totals from all rows', () => {
  const groups = groupByOrganizer(all, filterLocations(all, NO_LOCATION_FILTERS))
  expect(groups.map((g) => [g.key, g.locations.length, g.activeCount, g.totalCount])).toEqual([
    ['club:c1', 1, 1, 2],
    ['coach:u1', 1, 1, 1],
    ['shared', 1, 1, 1],
  ])
  expect(groups[0].courseCount).toBe(2)
  expect(groupByOrganizer(all, [all[1]]).map((g) => g.key)).toEqual(['club:c1'])
})

test('status counts and helpers', () => {
  expect(locationStatusCounts(all)).toEqual({ active: 3, inactive: 1, all: 4 })
  expect(hasLocationFilters({ status: 'all', query: ' ' })).toBe(false)
  expect(hasLocationFilters(NO_LOCATION_FILTERS)).toBe(true)
  expect(countLocations(1)).toBe('1 locație')
  expect(countLocations(21)).toBe('21 de locații')
})

test('search finds a location abroad by country and region', () => {
  const radstadt = loc({
    id: 'at',
    name: 'Sala Radstadt',
    city: 'Radstadt',
    county: 'Salzburg',
    country: 'AT',
  })
  const timis = loc({ id: 'ro', name: 'Bazin', city: 'Timișoara', county: 'Timiș' })
  const ids = (query: string) =>
    filterLocations([radstadt, timis], { status: 'all', query }).map((l) => l.id)
  expect(ids('Austria')).toEqual(['at'])
  expect(ids('salzburg')).toEqual(['at'])
  expect(ids('Timiș')).toEqual(['ro'])
})

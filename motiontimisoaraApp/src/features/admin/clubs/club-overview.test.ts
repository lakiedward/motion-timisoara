import type { AdminClub, AdminCourse } from '@/api/admin'
import {
  NO_CITY,
  NO_CLUB_FILTERS,
  clubCityCounts,
  clubOwnerMatch,
  filterClubs,
  groupClubs,
  hasClubFilters,
  matchesClubOwner,
  summarizeClubs,
} from './club-overview'

const club = (id: string, name: string, city: string | null, email: string | null): AdminClub => ({
  id,
  name,
  approved_at: '2026-09-01T00:00:00Z',
  rejected_at: null,
  rejection_kind: null,
  rejection_reason: null,
  rejected_by_name: null,
  city,
  email,
  phone: null,
  company_cui: null,
  company_name: null,
  company_address: null,
  company_reg_number: null,
})

const course = (club_id: string | null, active: boolean) => ({ club_id, active }) as AdminCourse

const clubs = [
  club('z', 'Zebra', 'Arad', 'z@club.ro'),
  club('a', 'Alpha', 'Timișoara', null),
  club('m', 'Mișcare', null, 'miscare@club.ro'),
]
const courses = [course('a', true), course('a', false), course('z', false), course(null, true)]

test('summarizeClubs sorts A→Z and counts active and total courses per club', () => {
  const s = summarizeClubs(clubs, courses)
  expect(s.map((c) => [c.name, c.activeCourses, c.totalCourses])).toEqual([
    ['Alpha', 1, 2],
    ['Mișcare', 0, 0],
    ['Zebra', 0, 1],
  ])
})

test('filterClubs combines city and diacritic-insensitive query', () => {
  const s = summarizeClubs(clubs, courses)
  const names = (f: Partial<typeof NO_CLUB_FILTERS>) =>
    filterClubs(s, { ...NO_CLUB_FILTERS, ...f }).map((c) => c.name)
  expect(names({})).toEqual(['Alpha', 'Mișcare', 'Zebra'])
  expect(names({ city: 'arad' })).toEqual(['Zebra'])
  expect(names({ city: NO_CITY })).toEqual(['Mișcare'])
  expect(names({ query: 'miscare@' })).toEqual(['Mișcare'])
  expect(names({ query: 'timisoara' })).toEqual(['Alpha'])
  expect(names({ city: 'arad', query: 'alpha' })).toEqual([])
})

test('the query also finds a club by CUI, with or without RO and spaces, and by company name', () => {
  const withCompany = summarizeClubs(
    [
      {
        ...club('c', 'Delfinii', 'Arad', null),
        company_cui: '49252540',
        company_name: 'SPORT ACVATIC S.R.L.',
      },
      { ...club('d', 'Rechinii', 'Arad', null), company_cui: 'RO 12345674', company_name: null },
      club('e', 'Club 4925', 'Arad', null),
    ],
    [],
  )
  const names = (query: string) =>
    filterClubs(withCompany, { ...NO_CLUB_FILTERS, query }).map((c) => c.name)
  expect(names('49252540')).toEqual(['Delfinii'])
  expect(names('RO49252540')).toEqual(['Delfinii'])
  expect(names('ro 4925 2540')).toEqual(['Delfinii'])
  expect(names('RO-49252540')).toEqual(['Delfinii'])
  expect(names('49.252.540')).toEqual(['Delfinii'])
  expect(names('12345674')).toEqual(['Rechinii'])
  expect(names('RO12345674')).toEqual(['Rechinii'])
  expect(names('4925')).toEqual(['Club 4925', 'Delfinii'])
  expect(names('sport acvatic')).toEqual(['Delfinii'])
  expect(names('99999999')).toEqual([])
})

test('the query also finds a club by the name or email of its owner account', () => {
  const owned = summarizeClubs(
    [
      {
        ...club('c', 'Delfinii', 'Arad', 'contact@delfinii.ro'),
        owner_user_id: 'u1',
        owner_name: 'Ștefan Ionescu',
        owner_email: 'stefan.ionescu@mail.ro',
        owner_role: 'COACH',
      },
      { ...club('d', 'Rechinii', 'Arad', null), owner_user_id: null, owner_name: null, owner_email: null, owner_role: null },
      club('e', 'Ionescu Sport', 'Arad', null),
    ],
    [],
  )
  const names = (query: string) =>
    filterClubs(owned, { ...NO_CLUB_FILTERS, query }).map((c) => c.name)
  expect(names('stefan')).toEqual(['Delfinii'])
  expect(names('ionescu')).toEqual(['Delfinii', 'Ionescu Sport'])
  expect(names('stefan.ionescu@')).toEqual(['Delfinii'])
  expect(names('necunoscut')).toEqual([])
  expect(matchesClubOwner(owned[0], 'ȘTEFAN')).toBe(true)
  expect(matchesClubOwner(owned[0], 'delfinii')).toBe(false)
  expect(matchesClubOwner(owned[0], '  ')).toBe(false)
  expect(clubOwnerMatch(owned[0], 'ionescu')).toBe('Ștefan Ionescu')
  expect(clubOwnerMatch(owned[0], '@mail.ro')).toBe('stefan.ionescu@mail.ro')
  expect(clubOwnerMatch(owned[0], 'arad')).toBeNull()
})

test('an owner email equal to the club email is not shown twice, and the club is still found', () => {
  const same = summarizeClubs(
    [
      {
        ...club('s', 'Rechinii', 'Arad', 'Antrenor@Rechinii.ro'),
        owner_user_id: 'u2',
        owner_name: 'Ana Pop',
        owner_email: 'antrenor@rechinii.ro',
        owner_role: 'CLUB',
      },
    ],
    [],
  )
  expect(clubOwnerMatch(same[0], 'antrenor@')).toBeNull()
  expect(clubOwnerMatch(same[0], 'ana pop')).toBe('Ana Pop')
  expect(filterClubs(same, { ...NO_CLUB_FILTERS, query: 'antrenor@' }).map((c) => c.name)).toEqual(['Rechinii'])
})

test('city counts cover the whole list; clubs without a city sort last', () => {
  const s = summarizeClubs(clubs, courses)
  expect(clubCityCounts(s)).toEqual([
    { id: 'arad', name: 'Arad', count: 1 },
    { id: 'timisoara', name: 'Timișoara', count: 1 },
    { id: NO_CITY, name: 'Fără oraș', count: 1 },
  ])
})

test('city spellings with and without diacritics share one group, named by the commonest', () => {
  const s = summarizeClubs(
    [
      club('1', 'A', 'Timișoara', null),
      club('2', 'B', 'Timisoara', null),
      club('3', 'C', 'Timișoara ', null),
    ],
    [],
  )
  expect(clubCityCounts(s)).toEqual([{ id: 'timisoara', name: 'Timișoara', count: 3 }])
})

test('activity groups split active, inactive-only and no-course clubs, skipping empty ones', () => {
  const s = summarizeClubs(clubs, courses)
  expect(groupClubs(s).map((g) => [g.key, g.clubs.map((c) => c.name)])).toEqual([
    ['active', ['Alpha']],
    ['inactive', ['Zebra']],
    ['none', ['Mișcare']],
  ])
})

test('hasClubFilters ignores a blank query', () => {
  expect(hasClubFilters(NO_CLUB_FILTERS)).toBe(false)
  expect(hasClubFilters({ ...NO_CLUB_FILTERS, query: '  ' })).toBe(false)
  expect(hasClubFilters({ ...NO_CLUB_FILTERS, city: 'Arad' })).toBe(true)
})

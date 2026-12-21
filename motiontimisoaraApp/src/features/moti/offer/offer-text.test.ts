import { expect, test } from 'vitest'

import { leftToPerson, matchLocation, offerPath } from './offer-text'

const places = [
  { id: '1', name: 'Bazin Olimpic', city: 'Timișoara' },
  { id: '2', name: 'Sala Dacia', city: 'Timișoara' },
  { id: '3', name: 'Sala Dacia', city: 'Arad' },
  { id: '4', name: 'Cabana', city: null },
]

test.each([
  ['bazin olimpic', '1'],
  ['BAZIN OLIMPIC, Timisoara', '1'],
  ['Sala Dacia Arad', '3'],
  ['Cabana', '4'],
  ['Sala Dacia', null],
  ['bazin', null],
  ['la Bazin Olimpic', null],
  ['', null],
])('%s matches only one exact place', (text, id) => {
  expect(matchLocation(text, places)).toBe(id)
})

test('lists what the person still fills in', () => {
  expect(leftToPerson({ kind: 'course' }, 'COACH')).toBe(
    'titlul, descrierea, sportul, locul, programul cu ore, prețul și poza',
  )
  expect(leftToPerson({ kind: 'activity', name: 'Delfinii', location: 'Bazin' }, 'CLUB')).toBe(
    'antrenorul, descrierea, sportul, data, orele, prețul și poza',
  )
  expect(leftToPerson({ kind: 'camp', name: 'Delfinii', description: 'Text' }, 'CLUB')).toBe(
    'perioada, locul, categoriile de vârstă, prețurile și poza',
  )
})

test('each role opens its own form', () => {
  expect(offerPath('course', 'COACH')).toBe('/coach/courses/new')
  expect(offerPath('camp', 'CLUB')).toBe('/club/camps/new')
})

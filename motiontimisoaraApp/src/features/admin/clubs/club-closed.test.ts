import { expect, test } from 'vitest'

import { clubClosed } from './club-closed'

test('doar oferta unui club cunoscut fără aprobare e închisă', () => {
  expect(clubClosed({ club_id: 'c1', club: { approved_at: null } })).toBe(true)
  expect(clubClosed({ club_id: 'c1', club: { approved_at: '2026-09-01T00:00:00Z' } })).toBe(false)
  expect(clubClosed({ club_id: null, club: null })).toBe(false)
  expect(clubClosed({ club_id: 'c1', club: null })).toBe(false)
})

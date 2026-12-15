import { expect, test } from 'vitest'

import { actionLabel } from './audit-labels'

test('deciziile despre cluburi au nume clare în jurnal', () => {
  expect(actionLabel({ action: 'club.approve', entityType: 'clubs' })).toBe('Club aprobat')
  expect(actionLabel({ action: 'club.reject', entityType: 'clubs' })).toBe('Club respins')
  expect(actionLabel({ action: 'club.unapprove', entityType: 'clubs' })).toBe('Aprobare retrasă')
})

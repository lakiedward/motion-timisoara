import { expect, test } from 'vitest'

import { actionLabel, cancellationLine, entityLabel } from './audit-labels'

test('deciziile despre cluburi au nume clare în jurnal', () => {
  expect(actionLabel({ action: 'club.approve', entityType: 'clubs' })).toBe('Club aprobat')
  expect(actionLabel({ action: 'club.reject', entityType: 'clubs' })).toBe('Club respins')
  expect(actionLabel({ action: 'club.unapprove', entityType: 'clubs' })).toBe('Aprobare retrasă')
})

test('anularea unei înscrieri spune cine s-a retras și ce bani rămân de rezolvat', () => {
  expect(actionLabel({ action: 'enrollment.cancel', entityType: 'enrollments' })).toBe(
    'Înscriere anulată',
  )
  expect(entityLabel('enrollments')).toBe('Înscriere')
  expect(
    cancellationLine({
      cancellation: { withdrawnBy: 'ORGANIZER', owed: 3000, undecided: 0, currency: 'RON' },
    }),
  ).toBe('A anulat organizatorul · de restituit 30,00 lei')
  expect(
    cancellationLine({
      cancellation: { withdrawnBy: 'PARTICIPANT', owed: 0, undecided: 3000, currency: 'RON' },
    }),
  ).toBe('S-a retras participantul · de decis 30,00 lei')
  expect(cancellationLine({})).toBeNull()
  expect(actionLabel({ action: 'enrollment.retain', entityType: 'enrollments' })).toBe(
    'Sumă reținută la anulare',
  )
  expect(cancellationLine({ retained: { amount: 2000, currency: 'RON' } })).toBe(
    'Reținut: 20,00 lei',
  )
})

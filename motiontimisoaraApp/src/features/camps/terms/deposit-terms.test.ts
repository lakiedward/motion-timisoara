import { test, expect } from 'vitest'
import { compactTerms, readTerms, termsMatch, termsSchema } from './deposit-terms'
test('condițiile sunt opționale, pot fi golite și sunt limitate pe câmp', () => {
  expect(compactTerms({ refund: '  ' })).toEqual({})
  expect(readTerms({}).depositTerms).toEqual({})
  expect(termsSchema.safeParse({ balanceDue: 'a'.repeat(2001) }).success).toBe(false)
})
test('un avans cere versiunea afișată pentru fiecare plătitor', () => {
  const offer = readTerms({ deposit_terms: { refund: 'Exemplu' }, deposit_terms_version: 'v1' })
  const line = { depositAmount: 1, depositTermsVersion: 'v1' }
  expect(termsMatch([line, { depositAmount: 0 }], offer)).toBe(true)
  expect(termsMatch([line, { ...line, depositTermsVersion: 'v2' }], offer)).toBe(false)
  expect(termsMatch([line], {})).toBe(false)
  expect(termsMatch([{ depositAmount: 1 }], offer)).toBe(false)
  expect(termsMatch([{ depositAmount: 1 }], {})).toBe(true)
})

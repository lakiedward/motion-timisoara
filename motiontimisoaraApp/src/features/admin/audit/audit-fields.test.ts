import { expect, test } from 'vitest'

import { fieldLabel, fieldList } from './audit-fields'

test('known columns get Romanian labels', () => {
  expect(fieldLabel('description')).toBe('descriere')
  expect(fieldLabel('phone')).toBe('telefon')
  expect(fieldLabel('approved_at')).toBe('aprobare')
  expect(fieldLabel('company_cui')).toBe('CUI')
})

test('an unknown column keeps its technical name', () => {
  expect(fieldLabel('brand_new_column')).toBe('brand_new_column')
})

test('the list joins labels and drops repeats', () => {
  expect(fieldList(['lat', 'lng', 'name'])).toBe('coordonate, nume')
  expect(fieldList(['rules_file_name', 'rules_file_size_bytes', 'x_y'])).toBe('fișier regulament, x_y')
})

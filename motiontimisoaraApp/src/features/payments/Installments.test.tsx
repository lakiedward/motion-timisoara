import { render, screen } from '@testing-library/react'
import { installment } from './installment'
import { Installments } from './Installments'
import { depositError, depositFields, fromCamp } from '../camps/deposit'
test('legacy and free rates require no collection', () => {
  expect(depositFields(fromCamp({}))).toEqual({ deposit_mode: 'OFF', deposit_value: 0 })
  expect(depositError({ depositMode: 'PERCENT', depositInput: '50' }, [0, 101])).toBeUndefined()
  for (const value of ['0', '100', '5.5', '-1', '1e1'])
    expect(depositError({ depositMode: 'PERCENT', depositInput: value }, [100])).toBeTruthy()
  expect(depositError({ depositMode: 'PERCENT', depositInput: '50' }, [1])).toBeTruthy()
  expect(depositError({ depositMode: 'FIXED', depositInput: '5' }, [0, 1000, 500])).toBeTruthy()
})
test('booking distinguishes deposit, balance and final payment', () => {
  const p = { status: 'PENDING', amount: 15000, currency: 'RON', deposit_amount: 3750 }
  const { rerender } = render(<Installments payment={p} />)
  expect(screen.getByText('Rest după avans 112,50 lei')).toBeVisible()
  const partial = { ...p, deposit_paid_at: '2026-12-17' }
  expect(installment(partial)?.amount).toBe(11250)
  rerender(<Installments payment={partial} />)
  expect(screen.getByText('Achitat 37,50 lei')).toBeVisible()
  rerender(<Installments payment={{ ...partial, status: 'SUCCEEDED' }} />)
  expect(screen.getByText('Rest 0,00 lei')).toBeVisible()
})

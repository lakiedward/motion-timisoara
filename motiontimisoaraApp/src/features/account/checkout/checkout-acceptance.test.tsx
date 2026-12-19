import { act, render, renderHook } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'

import TermsPage from '@/features/public/TermsPage'
import {
  TERMS_SHA256,
  TERMS_VERSION as SERVER_TERMS_VERSION,
} from '../../../../../supabase/functions/_shared/terms-version.ts'
import {
  TERMS_VERSION,
  acceptanceResetCode,
  useCheckoutAcceptance,
  rulesFingerprint,
  sha256Hex,
  termsTextForHash,
} from './checkout-acceptance'

test('amprenta termenilor corespunde textului afișat pe /termeni', async () => {
  const { container } = render(
    <MemoryRouter>
      <TermsPage />
    </MemoryRouter>,
  )
  const hash = await sha256Hex(termsTextForHash(container.textContent ?? ''))
  expect(
    hash,
    'Textul termenilor s-a schimbat: crește TERMS_VERSION și actualizează TERMS_SHA256',
  ).toBe(TERMS_SHA256)
})

test('serverul înregistrează aceeași versiune a termenilor ca pagina', () => {
  expect(SERVER_TERMS_VERSION).toBe(TERMS_VERSION)
})

test('amprenta regulamentului: fiecare sursă contează, textul se compară fără spații la capete', async () => {
  const path = 'club/regulament.pdf'
  const combined = await rulesFingerprint(path, ' text ')
  expect(combined).toBe(`file:${path}|text:${await sha256Hex('text')}`)
  expect(await rulesFingerprint(path, 'alt text')).not.toBe(combined)
  expect(await rulesFingerprint('club/v2.pdf', 'text')).not.toBe(combined)
  expect(await rulesFingerprint(path, '  ')).toBe('file:club/regulament.pdf')
  expect(await rulesFingerprint(null, '  Regulament  ')).toBe(
    `text:${await sha256Hex('Regulament')}`,
  )
  expect(await rulesFingerprint(null, '   ')).toBe('none')
  expect(await rulesFingerprint(undefined, null)).toBe('none')
})

test('după o schimbare de preț, termeni sau regulament se cere din nou confirmarea', () => {
  expect(acceptanceResetCode('PRICE_CHANGED')).toBe(true)
  expect(acceptanceResetCode('RULES_CHANGED')).toBe(true)
  expect(acceptanceResetCode('TERMS_CHANGED')).toBe(true)
  expect(acceptanceResetCode('DEPOSIT_TERMS_CHANGED')).toBe(true)
  expect(acceptanceResetCode('FORBIDDEN')).toBe(false)
  expect(acceptanceResetCode(undefined)).toBe(false)
})

test.each(['file:v2|text:a', 'file:v1|text:b', 'file:v1', 'text:a', 'none'])(
  'schimbarea la %s revocă acceptarea',
  (next) => {
    const { result, rerender } = renderHook((v: string) => useCheckoutAcceptance(v), {
      initialProps: 'file:v1|text:a',
    })
    act(() => {
      result.current.setAccepted(true)
      result.current.setStep(2)
    })
    rerender('file:v1|text:a')
    expect(result.current.accepted).toBe(true)
    rerender(next)
    expect(result.current.accepted).toBe(false)
    expect(result.current.step).toBe(1)
    rerender('file:v1|text:a')
    expect(result.current.accepted).toBe(false)
  },
)

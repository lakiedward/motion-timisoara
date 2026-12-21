import { act, render, renderHook } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'

import TermsPage from '@/features/public/TermsPage'
import {
  TERMS_SHA256 as REPO_TERMS_SHA256,
  TERMS_VERSION as REPO_TERMS_VERSION,
} from '../../../../../supabase/functions/_shared/terms-version.ts'
import {
  TERMS_VERSION,
  acceptanceResetCode,
  useCheckoutAcceptance,
  rulesFingerprint,
  sha256Hex,
  termsTextForHash,
} from './checkout-acceptance'

// create-enrollment v43 (b5e0d0ff) was deployed independently of master.
// Keep the release fingerprint pinned until the repository and deployment converge.
const deployedTerms = {
  version: '1.6',
  sha256: 'ce8a11ccf145ae670eb46d2d681fb57ee9cb17a71705ff64ffaca6ff62f884bd',
}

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
  ).toBe(deployedTerms.sha256)
})

test('pagina trimite versiunea acceptată de create-enrollment v43', () => {
  expect(TERMS_VERSION).toBe(deployedTerms.version)
  const repoTerms = { version: REPO_TERMS_VERSION, sha256: REPO_TERMS_SHA256 }
  expect([
    deployedTerms,
    { version: '1.5', sha256: '3a3948e121ca851a7f1ba29640fcd861b4f8d507d59990a0846ff6895b96f615' },
  ]).toContainEqual(repoTerms)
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

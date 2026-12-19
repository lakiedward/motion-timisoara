import { useState } from 'react'
import { MONTH_CHANGED, PACKAGE_CHANGED } from '@/lib/course-packages/checkout-choice'
import { TERMS_VERSION } from '@/features/public/terms/terms-sections'

export { TERMS_VERSION }

export async function sha256Hex(text: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text))
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('')
}

export async function rulesFingerprint(
  filePath: string | null | undefined,
  text: string | null | undefined,
): Promise<string> {
  const trimmed = text?.trim()
  const parts = []
  if (filePath) parts.push(`file:${filePath}`)
  if (trimmed) parts.push(`text:${await sha256Hex(trimmed)}`)
  return parts.join('|') || 'none'
}

export function termsTextForHash(text: string): string {
  return text.replace(/\s+/g, ' ').trim()
}

export function acceptanceResetCode(code: string | undefined): boolean {
  return (
    code === 'PRICE_CHANGED' ||
    code === PACKAGE_CHANGED ||
    code === MONTH_CHANGED ||
    code === 'RULES_CHANGED' ||
    code === 'TERMS_CHANGED' ||
    code === 'DEPOSIT_TERMS_CHANGED'
  )
}

export function useCheckoutAcceptance(rulesVersion?: string) {
  const [step, setStep] = useState(0)
  const [version, setVersion] = useState(rulesVersion)
  const [accepted, setAccepted] = useState(false)
  const [acceptedPrices, setAcceptedPrices] = useState<string | null>(null)
  if (version !== rulesVersion) {
    setVersion(rulesVersion)
    setAccepted(false)
    if (step > 1) setStep(1)
  }
  return { step, setStep, accepted, setAccepted, acceptedPrices, setAcceptedPrices }
}

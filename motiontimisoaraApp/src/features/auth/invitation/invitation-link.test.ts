import { afterEach, expect, test, vi } from 'vitest'

import {
  invitationExpiry,
  invitationMessage,
  invitationPath,
  invitationUrl,
  isInvitationCode,
  shareInvitation,
} from './invitation-link'

const originalShare = navigator.share
const originalClipboard = navigator.clipboard

afterEach(() => {
  Object.defineProperty(navigator, 'share', { configurable: true, value: originalShare })
  Object.defineProperty(navigator, 'clipboard', { configurable: true, value: originalClipboard })
})

test('the link uses the current web origin and the trimmed code', () => {
  expect(invitationUrl('https://master--motiontimisoara.netlify.app/', ' ABCD-2345 ')).toBe(
    'https://master--motiontimisoara.netlify.app/invitatie/ABCD-2345',
  )
  expect(invitationPath('AB/CD-2345')).toBe('/invitatie/AB%2FCD-2345')
})

test('the web link is never built from a native app origin', () => {
  expect(invitationUrl('capacitor://localhost', 'ABCD-2345', false)).toBe(
    'https://motionromania.ro/invitatie/ABCD-2345',
  )
})

test.each(['https://localhost', 'capacitor://localhost', 'http://localhost'])(
  'in the native app %s becomes the public site',
  (origin) => {
    expect(invitationUrl(origin, 'ABCD-2345', true)).toBe(
      'https://motionromania.ro/invitatie/ABCD-2345',
    )
  },
)

test('the native check is used by default', async () => {
  vi.resetModules()
  vi.doMock('@/lib/platform', () => ({ isNative: () => true }))
  const fresh = await import('./invitation-link')
  expect(fresh.invitationUrl('https://localhost', 'ABCD-2345')).toBe(
    'https://motionromania.ro/invitatie/ABCD-2345',
  )
  vi.doUnmock('@/lib/platform')
})

test('links expire after 14 days', () => {
  expect(invitationExpiry(new Date('2026-12-15T10:00:00.000Z'))).toBe('2026-12-29T10:00:00.000Z')
})

test('the message names the club and carries the link', () => {
  expect(invitationMessage(' Triatlon Team Timișoara ', 'https://x.test/invitatie/ABCD-2345')).toBe(
    'Ai primit invitație să te înscrii în Motion România ca antrenor la clubul Triatlon Team Timișoara. Deschide linkul: https://x.test/invitatie/ABCD-2345',
  )
})

test.each([
  ['ABCD-2345', true],
  ['  ABCD-2345 ', true],
  ['ABC', false],
  ['A'.repeat(129), false],
  [undefined, false],
])('code %j valid: %s', (value, valid) => {
  expect(isInvitationCode(value)).toBe(valid)
})

test('sharing uses the system share sheet when available', async () => {
  const share = vi.fn().mockResolvedValue(undefined)
  Object.defineProperty(navigator, 'share', { configurable: true, value: share })
  expect(await shareInvitation('mesaj')).toBe('shared')
  expect(share).toHaveBeenCalledWith({ text: 'mesaj' })
})

test('a dismissed share sheet copies nothing', async () => {
  const writeText = vi.fn()
  Object.defineProperty(navigator, 'share', {
    configurable: true,
    value: vi.fn().mockRejectedValue(new DOMException('closed', 'AbortError')),
  })
  Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } })
  expect(await shareInvitation('mesaj')).toBe('cancelled')
  expect(writeText).not.toHaveBeenCalled()
})

test('without a share sheet the message is copied', async () => {
  const writeText = vi.fn().mockResolvedValue(undefined)
  Object.defineProperty(navigator, 'share', { configurable: true, value: undefined })
  Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } })
  expect(await shareInvitation('mesaj')).toBe('copied')
  expect(writeText).toHaveBeenCalledWith('mesaj')
})

test('a failing share sheet falls back to copying, then reports failure', async () => {
  Object.defineProperty(navigator, 'share', {
    configurable: true,
    value: vi.fn().mockRejectedValue(new DOMException('no', 'NotAllowedError')),
  })
  Object.defineProperty(navigator, 'clipboard', {
    configurable: true,
    value: { writeText: vi.fn().mockRejectedValue(new Error('denied')) },
  })
  expect(await shareInvitation('mesaj')).toBe('failed')
})

import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'

import OAuthConsentPage from './OAuthConsentPage'
import { RequireAuth } from '@/routes/guards'
import {
  OAUTH_CONSENT_ERROR,
  OAUTH_CONSENT_INVALID,
  OAUTH_ROLE_REFUSED,
  OAuthConsentError,
  approveOAuthRequest,
  denyOAuthRequest,
  getOAuthRequest,
} from '@/api/oauth-consent'

const auth = vi.hoisted(() => ({ user: { id: 'u-1' } as { id: string } | null }))

const launch = vi.hoisted(() => ({ inbox: false }))
vi.mock('@/components/connected-assistants/inbox-notice', async (original) => ({
  ...(await original<typeof import('@/components/connected-assistants/inbox-notice')>()),
  get ASSISTANT_INBOX_LAUNCHED() {
    return launch.inbox
  },
}))
vi.mock('@/lib/auth-context', () => ({
  useAuth: () => ({ user: auth.user, loading: false, profileError: null, refresh: vi.fn() }),
}))
vi.mock('@/api/oauth-consent', async (original) => ({
  ...(await original<typeof import('@/api/oauth-consent')>()),
  getOAuthRequest: vi.fn(),
  approveOAuthRequest: vi.fn(),
  denyOAuthRequest: vi.fn(),
}))

const getRequest = vi.mocked(getOAuthRequest)
const approve = vi.mocked(approveOAuthRequest)
const deny = vi.mocked(denyOAuthRequest)
const assign = vi.fn()

const consent = {
  kind: 'consent' as const,
  authorizationId: 'auth-1',
  clientName: 'Claude',
  clientHost: 'claude.ai',
  redirectHost: 'claude.ai',
  email: 'antrenor@example.com',
  role: 'COACH' as const,
  allowed: true,
}

function LoginProbe() {
  const location = useLocation()
  return <p>login {location.search}</p>
}

function renderPage(url = '/oauth/consent?authorization_id=auth-1') {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[url]}>
        <Routes>
          <Route element={<RequireAuth />}>
            <Route path="/oauth/consent" element={<OAuthConsentPage />} />
          </Route>
          <Route path="/login" element={<LoginProbe />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  )
}

beforeEach(() => {
  launch.inbox = false
  auth.user = { id: 'u-1' }
  vi.stubGlobal('location', { ...window.location, assign })
})

afterEach(() => {
  vi.unstubAllGlobals()
  vi.clearAllMocks()
})

test('sends a signed-out visitor to login and back to the same request', () => {
  auth.user = null
  renderPage()
  expect(screen.getByText(/^login/)).toHaveTextContent(
    `login ?returnUrl=${encodeURIComponent('/oauth/consent?authorization_id=auth-1')}`,
  )
  expect(getRequest).not.toHaveBeenCalled()
})

test('shows the assistant, the account and what it can do, then approves', async () => {
  getRequest.mockResolvedValue(consent)
  let finish: (url: string) => void = () => {}
  approve.mockReturnValue(new Promise((resolve) => (finish = resolve)))
  renderPage()

  expect(screen.getByRole('status', { name: 'Se încarcă cererea de acces' })).toBeInTheDocument()
  expect(await screen.findByText('Claude')).toBeInTheDocument()
  expect(getRequest).toHaveBeenCalledWith('auth-1')
  expect(
    screen.getByRole('heading', { level: 1, name: 'Conectezi un asistent AI' }),
  ).toBeInTheDocument()
  expect(screen.getAllByText('claude.ai')).toHaveLength(2)
  expect(document.body).not.toHaveTextContent(/notificări/i)
  expect(screen.getByText('antrenor@example.com')).toBeInTheDocument()
  expect(
    screen.getByText(
      'Poate vedea și modifica datele din următoarele secțiuni ale contului tău de antrenor: cursuri, tabere, locații, anunțuri, prezență și plăți cash. Vede numele, vârsta și prezența copiilor înscriși la ofertele tale. Aceste date ajung la furnizorul asistentului ales de tine. Nu vede datele de sănătate și contactele părinților. Poți opri accesul oricând din profilul tău, la „Asistenți conectați”.',
    ),
  ).toBeInTheDocument()

  await userEvent.click(screen.getByRole('button', { name: 'Permite accesul' }))
  expect(approve).toHaveBeenCalledWith('auth-1')
  expect(screen.getByRole('button', { name: 'Se conectează…' })).toBeDisabled()
  expect(screen.getByRole('button', { name: 'Refuz' })).toBeDisabled()

  finish('https://claude.ai/api/mcp/auth_callback?code=abc')
  await waitFor(() =>
    expect(assign).toHaveBeenCalledWith('https://claude.ai/api/mcp/auth_callback?code=abc'),
  )
  expect(screen.getByRole('button', { name: 'Refuz' })).toBeDisabled()
})

test('explains notification access once it is launched', async () => {
  launch.inbox = true
  getRequest.mockResolvedValue(consent)
  renderPage()
  expect(await screen.findByText(/Accesul la notificări este oprit implicit/)).toBeVisible()
  expect(screen.getByText(/Dacă îi permiți accesul/)).toHaveTextContent('ultimele 30 de zile')
})

test('names the club account and denies on Refuz', async () => {
  getRequest.mockResolvedValue({ ...consent, role: 'CLUB' })
  deny.mockResolvedValue('https://claude.ai/api/mcp/auth_callback?error=access_denied')
  renderPage()

  expect(await screen.findByText(/contului tău de club:/)).toBeInTheDocument()
  await userEvent.click(screen.getByRole('button', { name: 'Refuz' }))
  expect(deny).toHaveBeenCalledWith('auth-1')
  expect(approve).not.toHaveBeenCalled()
  await waitFor(() =>
    expect(assign).toHaveBeenCalledWith(
      'https://claude.ai/api/mcp/auth_callback?error=access_denied',
    ),
  )
})

test('refuses parents and admins with only a back button that denies', async () => {
  getRequest.mockResolvedValue({ ...consent, role: 'PARENT', allowed: false })
  deny.mockResolvedValue('https://claude.ai/back')
  renderPage()

  expect(await screen.findByRole('alert')).toHaveTextContent(OAUTH_ROLE_REFUSED)
  expect(screen.queryByRole('button', { name: 'Permite accesul' })).not.toBeInTheDocument()
  expect(screen.queryByRole('button', { name: 'Refuz' })).not.toBeInTheDocument()
  expect(screen.queryByText(/Accesul la notificări/)).toBeNull()
  expect(screen.queryByText(/Poate vedea și modifica/)).not.toBeInTheDocument()

  await userEvent.click(screen.getByRole('button', { name: 'Înapoi' }))
  expect(deny).toHaveBeenCalledWith('auth-1')
  await waitFor(() => expect(assign).toHaveBeenCalledWith('https://claude.ai/back'))
})

test('shows an approval failure and lets the user try again', async () => {
  getRequest.mockResolvedValue(consent)
  approve.mockRejectedValueOnce(new OAuthConsentError(OAUTH_CONSENT_ERROR, false))
  renderPage()

  await userEvent.click(await screen.findByRole('button', { name: 'Permite accesul' }))
  expect(await screen.findByRole('alert')).toHaveTextContent(OAUTH_CONSENT_ERROR)
  expect(screen.getByRole('button', { name: 'Permite accesul' })).toBeEnabled()
  expect(assign).not.toHaveBeenCalled()
})

test('follows a redirect answer without showing the consent screen', async () => {
  getRequest.mockResolvedValue({ kind: 'redirect', url: 'https://claude.ai/done?code=xyz' })
  renderPage()

  await waitFor(() => expect(assign).toHaveBeenCalledWith('https://claude.ai/done?code=xyz'))
  expect(screen.queryByRole('button')).not.toBeInTheDocument()
})

test('an invalid request offers the home page and no retry', async () => {
  getRequest.mockRejectedValue(new OAuthConsentError(OAUTH_CONSENT_INVALID, true))
  renderPage('/oauth/consent')

  expect(await screen.findByRole('alert')).toHaveTextContent(OAUTH_CONSENT_INVALID)
  expect(screen.queryByRole('button', { name: 'Încearcă din nou' })).not.toBeInTheDocument()
  expect(screen.getByRole('link', { name: 'Mergi la pagina principală' })).toHaveAttribute(
    'href',
    '/',
  )
})

test('a temporary error retries the same request', async () => {
  getRequest
    .mockRejectedValueOnce(new OAuthConsentError(OAUTH_CONSENT_ERROR, false))
    .mockResolvedValueOnce(consent)
  renderPage()

  expect(await screen.findByRole('alert')).toHaveTextContent(OAUTH_CONSENT_ERROR)
  expect(screen.queryByRole('link', { name: 'Mergi la pagina principală' })).not.toBeInTheDocument()
  await userEvent.click(screen.getByRole('button', { name: 'Încearcă din nou' }))
  expect(await screen.findByRole('button', { name: 'Permite accesul' })).toBeEnabled()
  expect(getRequest).toHaveBeenCalledTimes(2)
})

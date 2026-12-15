import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { vi } from 'vitest'

import { Header } from './Header'

const authState = vi.hoisted(() => ({
  user: null as null | { name: string; email: string; role: string },
}))

vi.mock(
  '@/features/own-club/use-acting-as',
  async () => (await import('@/test/own-club')).withoutOwnedClub,
)
vi.mock('@/lib/auth-context', () => ({
  useAuth: () => ({ user: authState.user, loading: false, profileError: null, refresh: vi.fn() }),
}))

vi.mock('@/api/auth', () => ({
  signOut: vi.fn(),
}))

beforeEach(() => {
  authState.user = null
})

test('mobile menu marks the current page and keeps 44px link targets', async () => {
  const user = userEvent.setup()
  render(
    <MemoryRouter initialEntries={['/despre']}>
      <Header />
    </MemoryRouter>,
  )

  await user.click(screen.getByRole('button', { name: 'Meniu' }))
  const sheet = screen.getByRole('dialog')
  const current = within(sheet).getByRole('link', { name: 'Despre' })
  const other = within(sheet).getByRole('link', { name: 'Contact' })

  expect(current).toHaveAttribute('aria-current', 'page')
  expect(current).toHaveClass('bg-primary/10', 'text-primary', 'min-h-touch-target')
  expect(other).not.toHaveAttribute('aria-current')
  expect(other).toHaveClass('text-foreground', 'min-h-touch-target')
  expect(within(sheet).getByRole('link', { name: 'Înregistrare' })).toHaveClass('btn-cta')
})

test.each([
  ['guest', null, 'Navighează pe site, autentifică-te sau creează un cont.'],
  [
    'signed-in user',
    { name: 'Ana Spec', email: 'ana@example.com', role: 'PARENT' },
    'Navighează pe site, deschide contul tău sau deconectează-te.',
  ],
])('mobile menu has an accessible description for a %s', async (_, signedIn, description) => {
  authState.user = signedIn
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
  const user = userEvent.setup()
  render(
    <MemoryRouter initialEntries={['/']}>
      <Header />
    </MemoryRouter>,
  )

  await user.click(screen.getByRole('button', { name: 'Meniu' }))

  expect(screen.getByRole('dialog')).toHaveAccessibleDescription(description)
  expect(warn).not.toHaveBeenCalledWith(expect.stringContaining('aria-describedby'))
  warn.mockRestore()
})

test('choosing a link in the mobile menu closes it', async () => {
  const user = userEvent.setup()
  render(
    <MemoryRouter initialEntries={['/']}>
      <Header />
    </MemoryRouter>,
  )

  await user.click(screen.getByRole('button', { name: 'Meniu' }))
  await user.click(within(screen.getByRole('dialog')).getByRole('link', { name: 'Contact' }))

  expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
})

test('signing out from the mobile menu closes it', async () => {
  authState.user = { name: 'Ana Spec', email: 'ana@example.com', role: 'PARENT' }
  const user = userEvent.setup()
  render(
    <MemoryRouter initialEntries={['/']}>
      <Header />
    </MemoryRouter>,
  )

  await user.click(screen.getByRole('button', { name: 'Meniu' }))
  await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: /Deconectare/ }))

  expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
})

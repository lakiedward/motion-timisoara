import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { beforeEach, expect, test, vi } from 'vitest'
import type { Role } from '@/api/auth'
import * as api from '@/api/notifications/inbox'
import { NotificationBell } from './NotificationBell'
import NotificationsPage from './NotificationsPage'

const auth = vi.hoisted(() => ({ user: { id: 'one', role: 'PARENT' as Role } }))
vi.mock('@/lib/auth-context', () => ({ useAuth: () => auth }))
vi.mock('@/api/notifications/inbox', () => ({
  listNotifications: vi.fn(),
  getUnreadCount: vi.fn(),
  markNotificationRead: vi.fn(),
  markAllNotificationsRead: vi.fn(),
}))
vi.mock('@/api/notifications', () => ({
  pushNotifications: {
    subscribe: () => () => {},
    getSnapshot: () => disabled,
    disable: vi.fn(),
  },
  supportsWebPush: () => false,
  needsHomeScreenForPush: () => false,
}))
const disabled = { busy: false, pendingDisable: false }
const item = {
  id: 'row',
  kind: 'announcement',
  path: '/account/announcements',
  createdAt: '2026-12-16T08:30:00Z',
  readAt: null,
}
function renderInbox() {
  const client = new QueryClient()
  const view = () => (
    <QueryClientProvider client={client}>
      <MemoryRouter>
        <NotificationBell user={auth.user} />
        <NotificationsPage />
      </MemoryRouter>
    </QueryClientProvider>
  )
  const result = render(view())
  return () => result.rerender(view())
}

beforeEach(() => {
  vi.resetAllMocks()
  auth.user = { id: 'one', role: 'PARENT' }
  vi.mocked(api.getUnreadCount).mockResolvedValue(1)
  vi.mocked(api.listNotifications).mockResolvedValue([item])
  vi.mocked(api.markNotificationRead).mockResolvedValue()
  vi.mocked(api.markAllNotificationsRead).mockResolvedValue()
})

test.each(['PARENT', 'COACH', 'CLUB', 'ADMIN'] as const)(
  'shows history and marks read for %s',
  async (role) => {
    auth.user.role = role
    const user = userEvent.setup()
    renderInbox()
    expect(await screen.findByRole('link', { name: 'Notificări, 1 necitită' })).toHaveAttribute(
      'href',
      '/account/notifications',
    )
    expect(screen.getByRole('link', { name: /Dreptul tău la opoziție/ })).toHaveAttribute(
      'href',
      '/confidentialitate#opozitie-notificari',
    )
    expect(await screen.findByText(/· Necitită/)).toBeVisible()
    expect(screen.queryByRole('link', { name: /Anunț nou/ }) !== null).toBe(role === 'PARENT')
    vi.mocked(api.getUnreadCount).mockResolvedValue(0)
    vi.mocked(api.listNotifications).mockResolvedValue([{ ...item, readAt: item.createdAt }])
    await user.click(screen.getByRole('button', { name: /Marchează ca citită/ }))
    expect(api.markNotificationRead).toHaveBeenCalledWith('row')
    expect(await screen.findByText(/· Citită/)).toBeVisible()
    expect(await screen.findByRole('link', { name: 'Notificări' })).toBeVisible()
    await user.click(screen.getByText('Setări de notificare'))
    expect(screen.getByText(/indisponibile/)).toBeVisible()
  },
)

test('links to admin decisions only for the recipient and clears history on account change', async () => {
  auth.user.role = 'ADMIN'
  vi.mocked(api.listNotifications).mockResolvedValue([
    { ...item, kind: 'club_approval', path: '/admin/clubs' },
  ])
  const rerender = renderInbox()
  expect(await screen.findByRole('link', { name: /Club în/ })).toHaveAttribute(
    'href',
    '/admin/clubs',
  )
  auth.user = { id: 'two', role: 'CLUB' }
  vi.mocked(api.listNotifications).mockResolvedValue([])
  rerender()
  expect(screen.queryByText(/Club în/)).toBeNull()
  expect(await screen.findByText(/Nu ai notificări/)).toBeVisible()
})

test('rejects external destinations and reports failed writes without claiming success', async () => {
  vi.mocked(api.listNotifications).mockResolvedValue([{ ...item, path: '//example.org' }])
  vi.mocked(api.markAllNotificationsRead).mockRejectedValue(new Error())
  renderInbox()
  expect(await screen.findByText('Notificare Motion')).toBeVisible()
  expect(screen.queryByRole('link', { name: /Notificare Motion/ })).toBeNull()
  await userEvent.click(screen.getByText('Marchează toate ca citite'))
  expect(await screen.findByRole('alert')).toBeVisible()
  expect(screen.getByText(/· Necitită/)).toBeVisible()
})

test('retries history and opens the correct parent page', async () => {
  vi.mocked(api.listNotifications).mockRejectedValueOnce(new Error())
  renderInbox()
  await userEvent.click(await screen.findByRole('button', { name: 'Reîncearcă' }))
  const link = await screen.findByRole('link', { name: /Anunț nou/ })
  expect(link).toHaveAttribute('href', item.path)
  await userEvent.click(link)
  await waitFor(() => expect(api.markNotificationRead).toHaveBeenCalledWith(item.id))
})

test.each([
  ['COACH', 'review', '/coach/pareri'],
  ['COACH', 'enrollment', '/coach'],
  ['COACH', 'coach_change', '/coach'],
  ['CLUB', 'withdrawal', '/club'],
  ['CLUB', 'coach_change', '/club/coaches'],
  ['PARENT', 'low_sessions', '/account/enrollments'],
  ['PARENT', 'feedback', '/account'],
] as const)('opens the %s destination for %s', async (role, kind, path) => {
  auth.user.role = role
  vi.mocked(api.listNotifications).mockResolvedValue([{ ...item, kind, path }])
  renderInbox()
  const history = await screen.findByRole('list', { name: 'Istoric' })
  expect(history.querySelector('a')).toHaveAttribute('href', path)
  expect(history).not.toHaveTextContent('Notificare Motion')
})

test('keeps the extra row for the next page and returns to recent items', async () => {
  const rows = Array.from({ length: 9 }, (_, i) => ({ ...item, id: String(i) }))
  vi.mocked(api.listNotifications).mockImplementation(async (offset = 0) => rows.slice(offset))
  renderInbox()
  expect(await screen.findAllByRole('listitem')).toHaveLength(8)
  await userEvent.click(screen.getByText('Mai vechi'))
  expect(await screen.findAllByRole('listitem')).toHaveLength(1)
  expect(api.listNotifications).toHaveBeenLastCalledWith(8, 9)
  expect(screen.getByText('Mai vechi')).toBeDisabled()
  await userEvent.click(screen.getByText('Mai noi'))
  expect(await screen.findAllByRole('listitem')).toHaveLength(8)
})

test.each([
  ['course', '/cursuri'],
  ['camp', '/tabere'],
])('never promotes stale %s offers', async (kind, path) => {
  vi.mocked(api.listNotifications).mockResolvedValue([{ ...item, kind, path }])
  renderInbox()
  expect(await screen.findByText('Notificare Motion')).toBeVisible()
  expect(document.querySelector('a[href="' + path + '"]')).toBeNull()
})

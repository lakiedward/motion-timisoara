import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { toast } from 'sonner'
import { beforeEach, expect, test, vi } from 'vitest'

import ConnectedAssistantsSection from './ConnectedAssistantsSection'
import { disconnectAssistant, listConnectedAssistants } from '@/api/oauth-grants'

vi.mock('@/api/oauth-grants', async (original) => ({
  ...(await original<typeof import('@/api/oauth-grants')>()),
  listConnectedAssistants: vi.fn(),
  disconnectAssistant: vi.fn(),
}))
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }))
const auth = vi.hoisted(() => ({ userId: 'coach-1' }))
vi.mock('@/lib/auth-context', () => ({
  useAuth: () => ({ user: { id: auth.userId, name: 'Antrenor', role: 'COACH' } }),
}))

const claude = {
  clientId: 'c1',
  name: 'Claude',
  host: 'claude.ai',
  connectedAt: '2026-12-01T10:00:00Z',
}
const script = { clientId: 'c2', name: 'Script MCP', host: null, connectedAt: '2026-12-09T10:00:00Z' }

function renderSection(
  queryClient = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: 30_000 } } }),
) {
  return render(
    <QueryClientProvider client={queryClient}>
      <ConnectedAssistantsSection />
    </QueryClientProvider>,
  )
}

beforeEach(() => {
  auth.userId = 'coach-1'
  vi.mocked(listConnectedAssistants).mockReset()
  vi.mocked(disconnectAssistant).mockReset()
  vi.mocked(toast.success).mockReset()
  vi.mocked(toast.error).mockReset()
})

test('lists each assistant with its website and connection date', async () => {
  vi.mocked(listConnectedAssistants).mockResolvedValue([script, claude])
  renderSection()
  const rows = await screen.findAllByRole('listitem')
  expect(rows).toHaveLength(2)
  expect(within(rows[0]).getByText('Script MCP')).toBeInTheDocument()
  expect(rows[0]).toHaveTextContent('conectat din 09.12.2026')
  expect(within(rows[1]).getByText('claude.ai')).toBeInTheDocument()
  expect(rows[1]).toHaveTextContent('conectat din 01.12.2026')
})

test('another account signed in on the same app never sees the previous list', async () => {
  vi.mocked(listConnectedAssistants).mockResolvedValueOnce([claude]).mockResolvedValue([])
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: 30_000 } },
  })
  const first = renderSection(queryClient)
  expect(await screen.findByText('Claude')).toBeInTheDocument()
  first.unmount()
  auth.userId = 'club-1'
  renderSection(queryClient)
  expect(screen.queryByText('Claude')).not.toBeInTheDocument()
  expect(await screen.findByText('Niciun asistent conectat')).toBeInTheDocument()
  expect(listConnectedAssistants).toHaveBeenCalledTimes(2)
})

test('disconnecting asks first, revokes the grant and refreshes the list', async () => {
  vi.mocked(listConnectedAssistants).mockResolvedValueOnce([script, claude]).mockResolvedValue([script])
  vi.mocked(disconnectAssistant).mockResolvedValue()
  const user = userEvent.setup()
  renderSection()
  await user.click(await screen.findByRole('button', { name: 'Deconectează Claude' }))
  const dialog = screen.getByRole('alertdialog', { name: 'Deconectezi Claude?' })
  expect(disconnectAssistant).not.toHaveBeenCalled()
  await user.click(within(dialog).getByRole('button', { name: 'Deconectează' }))
  expect(disconnectAssistant).toHaveBeenCalledWith('c1')
  expect(await screen.findAllByRole('listitem')).toHaveLength(1)
  expect(screen.queryByText('Claude')).not.toBeInTheDocument()
  expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument()
  expect(toast.success).toHaveBeenCalledWith('Claude nu mai are acces la contul tău.')
})

test('cancelling the confirmation keeps the assistant connected', async () => {
  vi.mocked(listConnectedAssistants).mockResolvedValue([claude])
  const user = userEvent.setup()
  renderSection()
  await user.click(await screen.findByRole('button', { name: 'Deconectează Claude' }))
  await user.click(screen.getByRole('button', { name: 'Anulează' }))
  expect(disconnectAssistant).not.toHaveBeenCalled()
  expect(screen.getByText('Claude')).toBeInTheDocument()
})

test('a failed disconnect keeps the dialog open and shows the reason', async () => {
  vi.mocked(listConnectedAssistants).mockResolvedValue([claude])
  vi.mocked(disconnectAssistant).mockRejectedValue(
    new Error('Nu am putut deconecta asistentul. Încearcă din nou.'),
  )
  const user = userEvent.setup()
  renderSection()
  await user.click(await screen.findByRole('button', { name: 'Deconectează Claude' }))
  await user.click(
    within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Deconectează' }),
  )
  expect(toast.error).toHaveBeenCalledWith('Nu am putut deconecta asistentul. Încearcă din nou.')
  expect(screen.getByRole('alertdialog')).toBeInTheDocument()
})

test('shows the empty state when no assistant is connected', async () => {
  vi.mocked(listConnectedAssistants).mockResolvedValue([])
  renderSection()
  expect(await screen.findByText('Niciun asistent conectat')).toBeInTheDocument()
  expect(screen.queryByRole('list')).not.toBeInTheDocument()
})

test('a load error offers a retry that reloads the list', async () => {
  vi.mocked(listConnectedAssistants)
    .mockRejectedValueOnce(new Error('Nu am putut încărca asistenții conectați. Încearcă din nou.'))
    .mockResolvedValue([claude])
  const user = userEvent.setup()
  renderSection()
  expect(await screen.findByRole('alert')).toHaveTextContent(
    'Nu am putut încărca asistenții conectați.',
  )
  await user.click(screen.getByRole('button', { name: 'Reîncearcă' }))
  expect(await screen.findByText('Claude')).toBeInTheDocument()
})

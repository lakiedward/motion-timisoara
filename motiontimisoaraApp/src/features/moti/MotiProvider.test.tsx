import { act, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { createMemoryRouter, Outlet, RouterProvider, useLocation } from 'react-router-dom'
import { beforeEach, describe, expect, test, vi } from 'vitest'

import { LeaveFormDialog } from '@/components/leave-form/LeaveFormDialog'
import { useLeaveGuard } from '@/components/leave-form/useLeaveGuard'
import { askMoti } from '@/api/moti'
import { MotiButton } from './MotiButton'
import { MotiProvider } from './MotiProvider'

const auth = vi.hoisted(() => ({ role: 'CLUB' as string }))

vi.mock(
  '@/features/own-club/use-acting-as',
  async () => (await import('@/test/own-club')).withoutOwnedClub,
)
vi.mock('@/lib/auth-context', () => ({
  useAuth: () => ({
    user: { id: 'u1', email: 'x@y.test', name: 'Club Test', role: auth.role },
    loading: false,
    profileError: null,
    refresh: vi.fn(),
  }),
}))

vi.mock('@/api/moti', () => ({ askMoti: vi.fn() }))

const ask = vi.mocked(askMoti)

function Where() {
  return <p data-testid="where">{useLocation().pathname}</p>
}

function DraftPage() {
  return (
    <label>
      Nume locație
      <input />
    </label>
  )
}

function GuardedPage() {
  const guard = useLeaveGuard(true)
  return (
    <>
      <input aria-label="Titlu" />
      <LeaveFormDialog {...guard.dialog} />
    </>
  )
}

function renderAt(path: string) {
  const router = createMemoryRouter(
    [
      {
        element: (
          <MotiProvider>
            <MotiButton />
            <Where />
            <Outlet />
          </MotiProvider>
        ),
        children: [
          { path: '/club/locations', element: <DraftPage /> },
          { path: '/club/locations/new', element: <p>Locație nouă</p> },
          { path: '/club/activities/new', element: <GuardedPage /> },
          { path: '/club', element: <p>Panou</p> },
          { path: '/coach', element: <p>Panou antrenor</p> },
          { path: '/admin', element: <p>Admin</p> },
        ],
      },
    ],
    { initialEntries: [path] },
  )
  render(<RouterProvider router={router} />)
  return router
}

async function openMoti(user: ReturnType<typeof userEvent.setup>) {
  await user.click(screen.getByRole('button', { name: 'Ajutor' }))
  return screen.findByRole('dialog', { name: 'Moti · Ajutor' })
}

async function askText(user: ReturnType<typeof userEvent.setup>, text: string) {
  await user.type(screen.getByRole('textbox', { name: 'Întrebarea ta' }), text)
  await user.click(screen.getByRole('button', { name: 'Trimite' }))
}

beforeEach(() => {
  auth.role = 'CLUB'
  ask.mockReset()
  ask.mockResolvedValue({ status: 'unavailable' })
})

describe('Moti', () => {
  test.each(['COACH', 'CLUB'])('%s reads notification steps offline', async (role) => {
    auth.role = role
    const user = userEvent.setup()
    renderAt('/' + role.toLowerCase())
    const panel = await openMoti(user)
    await askText(user, 'Cum marchez toate notificările ca citite?')
    await user.click(await within(panel).findByRole('button', { name: 'Arată-mi pașii' }))
    expect(within(panel).getByText(/„Marchează toate ca citite”/)).toBeVisible()
    expect(within(panel).getByText(/ultimelor 30 de zile/)).toBeVisible()
    expect(ask).not.toHaveBeenCalled()
  })

  test.each(['PARENT', 'ADMIN'])('%s does not see Moti', (role) => {
    auth.role = role
    renderAt(role === 'ADMIN' ? '/admin' : '/club')
    expect(screen.queryByRole('button', { name: 'Ajutor' })).not.toBeInTheDocument()
  })

  test('a club sees suggestions for the screen and opens the guide without the server', async () => {
    const user = userEvent.setup()
    renderAt('/club/locations')
    const panel = await openMoti(user)
    const suggestions = within(panel).getByRole('region', { name: 'Sugestii pentru ecranul ăsta' })
    expect(within(suggestions).getAllByRole('button')).toHaveLength(3)
    await user.click(
      within(suggestions).getByRole('button', { name: 'Unde adaug o locație nouă?' }),
    )
    await user.click(within(panel).getByRole('button', { name: 'Arată-mi pașii' }))
    expect(within(panel).getByText('Apasă „Locație nouă”.')).toBeInTheDocument()
    await user.click(within(panel).getByRole('button', { name: 'Adaugă locație' }))
    expect(screen.getByTestId('where')).toHaveTextContent('/club/locations/new')
    expect(ask).not.toHaveBeenCalled()
  })

  test('the panel says Moti is an automatic assistant and links to the privacy details', async () => {
    const user = userEvent.setup()
    renderAt('/club')
    const panel = await openMoti(user)
    expect(
      within(panel).getByText(
        /Moti e un asistent automat și poate greși\. Nu scrie date personale\./,
      ),
    ).toBeInTheDocument()
    expect(within(panel).getByRole('link', { name: 'Detalii' })).toHaveAttribute(
      'href',
      '/confidentialitate#furnizori-si-control',
    )
  })

  test('the plan example is answered locally', async () => {
    const user = userEvent.setup()
    renderAt('/club')
    const panel = await openMoti(user)
    await askText(user, 'Unde pun piscina nouă?')
    expect(await within(panel).findByRole('button', { name: 'Adaugă locație' })).toBeInTheDocument()
    expect(ask).not.toHaveBeenCalled()
  })

  test('personal data is refused before anything is sent', async () => {
    const user = userEvent.setup()
    renderAt('/club')
    const panel = await openMoti(user)
    await askText(user, 'copilul meu Andrei nu apare la prezență')
    expect(await within(panel).findByText(/Scoate datele personale/)).toBeInTheDocument()
    expect(within(panel).getByText(/a rămas pe dispozitiv/)).toBeInTheDocument()
    expect(ask).not.toHaveBeenCalled()
  })

  test('Motion received a question rejected before AI', async () => {
    ask.mockResolvedValue({ status: 'sensitive' })
    const user = userEvent.setup()
    renderAt('/club')
    const panel = await openMoti(user)
    await askText(user, 'Cum verific o confirmare?')
    expect(
      await within(panel).findByText(/Motion a primit întrebarea.*înainte să ajungă la AI/),
    ).toBeInTheDocument()
    expect(within(panel).queryByText(/a rămas pe dispozitiv|Nu am trimis nimic/)).toBeNull()
    expect(ask).toHaveBeenCalledTimes(1)
  })

  test('an unclear question goes to the server with only the question and the screen key', async () => {
    ask.mockResolvedValue({ status: 'match', guideId: 'club.coach-add' })
    const user = userEvent.setup()
    renderAt('/club/locations')
    const panel = await openMoti(user)
    await askText(user, 'ce fac cu omul nou din echipa')
    expect(
      await within(panel).findByRole('button', { name: 'Deschide Antrenori' }),
    ).toBeInTheDocument()
    expect(ask).toHaveBeenCalledWith('ce fac cu omul nou din echipa', 'locations')
  })

  test('a server guide that the role may not open is ignored', async () => {
    ask.mockResolvedValue({ status: 'match', guideId: 'coach.entrance-code' })
    const user = userEvent.setup()
    renderAt('/club')
    const panel = await openMoti(user)
    await askText(user, 'ce fac cu omul nou din echipa')
    await waitFor(() => expect(ask).toHaveBeenCalled())
    expect(await within(panel).findByText(/Te referi la|Nu am încă un ghid/)).toBeInTheDocument()
    expect(within(panel).queryByRole('button', { name: 'Codul de la intrare' })).toBeNull()
  })

  test('when the server is unavailable the local guide still answers', async () => {
    ask.mockResolvedValue({ status: 'unavailable' })
    const user = userEvent.setup()
    renderAt('/club')
    const panel = await openMoti(user)
    await askText(user, 'organizez ceva la munte vara')
    await waitFor(() => expect(ask).toHaveBeenCalled())
    expect(await within(panel).findByText(/Te referi la|Nu am încă un ghid/)).toBeInTheDocument()
    await new Promise((resolve) => setTimeout(resolve, 300))
    expect(ask).toHaveBeenCalledTimes(1)
  })

  test('a category shows its guides', async () => {
    ask.mockResolvedValue({ status: 'none' })
    const user = userEvent.setup()
    renderAt('/club')
    const panel = await openMoti(user)
    await askText(user, 'zzz qqq')
    await user.click(await within(panel).findByRole('button', { name: 'Tabere' }))
    expect(
      within(panel).getByRole('button', { name: 'Unde văd copiii înscriși la tabără?' }),
    ).toBeInTheDocument()
  })

  test('closing keeps what was typed in the page', async () => {
    const user = userEvent.setup()
    renderAt('/club/locations')
    await user.type(screen.getByLabelText('Nume locație'), 'Bazin Nord')
    await openMoti(user)
    await user.click(screen.getByRole('button', { name: 'Închide' }))
    expect(screen.getByLabelText('Nume locație')).toHaveValue('Bazin Nord')
  })

  test('leaving a page with typed text asks first', async () => {
    const user = userEvent.setup()
    renderAt('/club/locations')
    await user.type(screen.getByLabelText('Nume locație'), 'Bazin Nord')
    const panel = await openMoti(user)
    await askText(user, 'Unde pun piscina nouă?')
    await user.click(await within(panel).findByRole('button', { name: 'Adaugă locație' }))
    const confirm = await screen.findByRole('alertdialog', { name: 'Renunți la modificări?' })
    await user.click(within(confirm).getByRole('button', { name: 'Rămân' }))
    expect(screen.getByTestId('where')).toHaveTextContent('/club/locations')
    expect(screen.getByLabelText('Nume locație')).toHaveValue('Bazin Nord')
  })

  test('a form with its own leave guard asks once, with its own dialog', async () => {
    const user = userEvent.setup()
    renderAt('/club/activities/new')
    await user.type(screen.getByLabelText('Titlu'), 'Ieșire')
    const panel = await openMoti(user)
    await askText(user, 'Unde pun piscina nouă?')
    await user.click(await within(panel).findByRole('button', { name: 'Adaugă locație' }))
    expect(await screen.findAllByRole('alertdialog')).toHaveLength(1)
    await user.click(screen.getByRole('button', { name: 'Renunț' }))
    await waitFor(() =>
      expect(screen.getByTestId('where')).toHaveTextContent('/club/locations/new'),
    )
  })

  test('a coach gets coach destinations', async () => {
    auth.role = 'COACH'
    const user = userEvent.setup()
    renderAt('/coach')
    const panel = await openMoti(user)
    await askText(user, 'unde e codul de la intrare')
    expect(
      await within(panel).findByRole('button', { name: 'Codul de la intrare' }),
    ).toBeInTheDocument()
  })
  test('after leaving and coming back, an untouched page does not ask again', async () => {
    const user = userEvent.setup()
    renderAt('/club/locations')
    await user.type(screen.getByLabelText('Nume locație'), 'Bazin Nord')
    let panel = await openMoti(user)
    await askText(user, 'Unde pun piscina nouă?')
    await user.click(await within(panel).findByRole('button', { name: 'Adaugă locație' }))
    await user.click(await screen.findByRole('button', { name: 'Renunț' }))
    await waitFor(() =>
      expect(screen.getByTestId('where')).toHaveTextContent('/club/locations/new'),
    )
    panel = await openMoti(user)
    await askText(user, 'cum schimb adresa locatiei')
    await user.click(await within(panel).findByRole('button', { name: 'Deschide Locații' }))
    await waitFor(() =>
      expect(screen.getByTestId('where')).toHaveTextContent(/^\/club\/locations$/),
    )
    expect(screen.getByLabelText('Nume locație')).toHaveValue('')
    panel = await openMoti(user)
    await askText(user, 'Unde pun piscina nouă?')
    const buttons = await within(panel).findAllByRole('button', { name: 'Adaugă locație' })
    await user.click(buttons[buttons.length - 1])
    expect(screen.queryByRole('alertdialog')).toBeNull()
    expect(screen.getByTestId('where')).toHaveTextContent('/club/locations/new')
  })

  test('suggestions fold after the first answer and can be opened again', async () => {
    const user = userEvent.setup()
    renderAt('/club/locations')
    const panel = await openMoti(user)
    await user.click(within(panel).getByRole('button', { name: 'Unde adaug o locație nouă?' }))
    const toggle = within(panel).getByRole('button', { name: 'Sugestii pentru ecranul ăsta' })
    expect(toggle).toHaveAttribute('aria-expanded', 'false')
    expect(
      within(panel).queryByRole('button', { name: 'Cum schimb adresa unei locații?' }),
    ).toBeNull()
    await user.click(toggle)
    expect(
      within(panel).getByRole('button', { name: 'Cum schimb adresa unei locații?' }),
    ).toBeInTheDocument()
  })
  test('going back with the browser starts a clean visit', async () => {
    const user = userEvent.setup()
    const router = renderAt('/club/locations')
    await user.type(screen.getByLabelText('Nume locație'), 'Bazin Nord')
    let panel = await openMoti(user)
    await askText(user, 'Unde pun piscina nouă?')
    await user.click(await within(panel).findByRole('button', { name: 'Adaugă locație' }))
    await user.click(await screen.findByRole('button', { name: 'Renunț' }))
    await waitFor(() =>
      expect(screen.getByTestId('where')).toHaveTextContent('/club/locations/new'),
    )
    await act(() => router.navigate(-1))
    await waitFor(() =>
      expect(screen.getByTestId('where')).toHaveTextContent(/^\/club\/locations$/),
    )
    expect(screen.getByLabelText('Nume locație')).toHaveValue('')
    panel = await openMoti(user)
    await askText(user, 'Unde pun piscina nouă?')
    const buttons = await within(panel).findAllByRole('button', { name: 'Adaugă locație' })
    await user.click(buttons[buttons.length - 1])
    expect(screen.queryByRole('alertdialog')).toBeNull()
    expect(screen.getByTestId('where')).toHaveTextContent('/club/locations/new')
  })
  test('Luna asking for details is shown even with no local choices', async () => {
    ask.mockResolvedValue({ status: 'clarify' })
    const user = userEvent.setup()
    renderAt('/club')
    const panel = await openMoti(user)
    await askText(user, 'nu merge')
    expect(
      await within(panel).findByText(/Spune-mi puțin mai precis ce vrei să faci/),
    ).toBeInTheDocument()
    expect(within(panel).getByRole('button', { name: 'Tabere' })).toBeInTheDocument()
  })

  test('a feature Motion does not have gets no guide', async () => {
    ask.mockResolvedValue({ status: 'match', guideId: 'club.announcement-new' })
    const user = userEvent.setup()
    renderAt('/club')
    const panel = await openMoti(user)
    await askText(user, 'cum trimit SMS la toti parintii')
    expect(await within(panel).findByText(/Motion nu are trimitere prin SMS/)).toBeInTheDocument()
    expect(within(panel).queryByRole('button', { name: 'Deschide Anunțuri' })).toBeNull()
    expect(ask).not.toHaveBeenCalled()
  })
})

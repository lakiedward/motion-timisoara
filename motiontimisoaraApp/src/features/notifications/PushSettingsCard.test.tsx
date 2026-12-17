import { act, fireEvent, render, screen, cleanup, waitFor } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { PushSnapshot } from '@/api/notifications/types'
import { PushSettingsCard } from './PushSettingsCard'

const mocks = vi.hoisted(() => ({
  account: 'parent',
  gate: vi.fn(),
  role: 'PARENT',
  supported: true,
  web: false,
  homeScreen: false,
  granted: false,
  prompt: vi.fn(),
  toast: vi.fn(),
  state: { status: 'disabled', busy: false, error: null, pendingDisable: false } as PushSnapshot,
  enable: vi.fn(),
  disable: vi.fn(),
  restore: vi.fn(),
  listeners: new Set<() => void>(),
}))

vi.mock('sonner', () => ({ toast: { success: mocks.toast } }))
vi.mock('@/lib/auth-context', () => ({
  useAuth: () => ({ user: { id: mocks.account, role: mocks.role }, loading: false }),
}))
vi.mock('@/api/notifications', () => ({
  isWebPushEnabled: mocks.gate,
  supportsPush: () => mocks.supported,
  supportsWebPush: () => mocks.web,
  needsHomeScreenForPush: () => mocks.homeScreen,
  webPushPermissionGranted: () => mocks.granted,
  promptWebPushPermission: mocks.prompt,
  pushNotifications: {
    getSnapshot: () => mocks.state,
    subscribe: (fn: () => void) => {
      mocks.listeners.add(fn)
      return () => mocks.listeners.delete(fn)
    },
    enable: mocks.enable,
    disable: mocks.disable,
    restore: mocks.restore,
  },
}))

function mount(hideWhenEnabled = false) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  })
  return render(
    <QueryClientProvider client={client}>
      <PushSettingsCard hideWhenEnabled={hideWhenEnabled} />
    </QueryClientProvider>,
  )
}

beforeEach(() => {
  vi.clearAllMocks()
  mocks.account = 'parent'
  mocks.gate.mockResolvedValue(true)
  mocks.role = 'PARENT'
  mocks.supported = true
  mocks.web = false
  mocks.homeScreen = false
  mocks.granted = false
  mocks.state = { status: 'disabled', busy: false, error: null, pendingDisable: false }
})
afterEach(cleanup)

it('renders nothing on web and never requests native consent', () => {
  mocks.supported = false
  const { container } = mount()
  expect(container).toBeEmptyDOMElement()
  expect(mocks.enable).not.toHaveBeenCalled()
})

it('explains the three event types and optional consent before activation', async () => {
  mount()
  expect(
    screen.getByText(/Primești anunțuri de la organizatori, confirmări de prezență/),
  ).toBeInTheDocument()
  expect(screen.getByText(/Android îți va cere permisiunea/)).toBeInTheDocument()
  expect(mocks.enable).not.toHaveBeenCalled()
  await act(async () => {
    fireEvent.click(screen.getByRole('button', { name: 'Activează notificările' }))
  })
  expect(mocks.enable).toHaveBeenCalledExactlyOnceWith('parent')
})

it('shows a loading skeleton without an activation control', () => {
  mocks.state = { ...mocks.state, status: 'loading' }
  mount()
  expect(
    screen.getByRole('status', { name: 'Se încarcă setările notificărilor' }),
  ).toBeInTheDocument()
  expect(screen.queryByRole('button')).not.toBeInTheDocument()
})

it('offers global opt-out when this phone is enabled', async () => {
  mocks.state = { ...mocks.state, status: 'enabled' }
  mount()
  expect(screen.getByText(/pe toate telefoanele/)).toBeInTheDocument()
  await act(async () => {
    fireEvent.click(screen.getByRole('button', { name: 'Dezactivează notificările' }))
  })
  expect(mocks.disable).toHaveBeenCalledExactlyOnceWith('parent')
})

it('keeps denied permission distinct and tells the parent where to re-enable it', async () => {
  mocks.state = { ...mocks.state, status: 'denied' }
  mount()
  expect(screen.getByText(/Setări → Aplicații → Motion România → Notificări/)).toBeInTheDocument()
  await act(async () => {
    fireEvent.click(screen.getByRole('button', { name: 'Reîncearcă' }))
  })
  expect(mocks.restore).toHaveBeenCalledExactlyOnceWith('parent')
  expect(mocks.enable).not.toHaveBeenCalled()
})

it('shows the offline opt-out failure and retries disabling, not activation', async () => {
  mocks.state = {
    status: 'error',
    busy: false,
    error: 'Dezactivarea contului nu a fost salvată.',
    pendingDisable: true,
  }
  mount()
  expect(screen.getByRole('alert')).toHaveTextContent('Dezactivarea contului nu a fost salvată.')
  await act(async () => {
    fireEvent.click(screen.getByRole('button', { name: 'Reîncearcă' }))
  })
  expect(mocks.disable).toHaveBeenCalledExactlyOnceWith('parent')
  expect(mocks.enable).not.toHaveBeenCalled()
})

it('uses browser wording on the website and asks permission inside the click', async () => {
  mocks.web = true
  mount()
  expect(await screen.findByText('Configurează alertele')).toBeInTheDocument()
  expect(screen.getByRole('status')).toHaveTextContent('Notificările sunt oprite în acest browser.')
  expect(screen.getByText(/browserul îți va cere permisiunea/)).toBeInTheDocument()
  expect(screen.queryByText(/Android/)).not.toBeInTheDocument()
  fireEvent.click(await screen.findByRole('button', { name: 'Configurează alertele' }))
  expect(mocks.prompt).not.toHaveBeenCalled()
  expect(screen.getByRole('alertdialog')).toHaveTextContent(/ecranul blocat/)
  expect(screen.getByRole('link', { name: 'Confidențialitate' })).toHaveAttribute(
    'href',
    '/confidentialitate#alerte-browser',
  )
  fireEvent.click(screen.getByRole('button', { name: 'Activează alertele' }))
  expect(mocks.prompt).toHaveBeenCalledOnce()
  await act(async () => undefined)
  expect(mocks.enable).toHaveBeenCalledWith('parent')
})

it('explains how to unblock a browser that denied notifications', async () => {
  mocks.web = true
  mocks.state = { status: 'denied', busy: false, error: null, pendingDisable: false }
  mount()
  expect(await screen.findByText(/Browserul blochează notificările/)).toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'Reîncearcă' })).toBeInTheDocument()
})

it('tells iPhone visitors in Safari to add Motion to the home screen first', async () => {
  mocks.supported = false
  mocks.homeScreen = true
  mount()
  expect(await screen.findByRole('heading', { name: 'Notificări pe iPhone' })).toBeInTheDocument()
  expect(screen.getByText(/Adaugă pe ecranul principal/)).toBeInTheDocument()
  fireEvent.click(screen.getByRole('button', { name: 'Dezactivează notificările' }))
  await waitFor(() => expect(mocks.disable).toHaveBeenCalledExactlyOnceWith('parent'))
  expect(mocks.prompt).not.toHaveBeenCalled()
})

it('leaves the dashboard once notifications are on and confirms where to turn them off', async () => {
  mocks.web = true
  mocks.enable.mockImplementation(async () => {
    mocks.state = { status: 'enabled', busy: false, error: null, pendingDisable: false }
    mocks.listeners.forEach((fn) => fn())
  })
  const view = mount(true)
  fireEvent.click(await screen.findByRole('button', { name: 'Configurează alertele' }))
  expect(mocks.prompt).not.toHaveBeenCalled()
  expect(screen.getByRole('alertdialog')).toHaveTextContent(/ecranul blocat/)
  expect(screen.getByRole('link', { name: 'Confidențialitate' })).toHaveAttribute(
    'href',
    '/confidentialitate#alerte-browser',
  )
  fireEvent.click(screen.getByRole('button', { name: 'Activează alertele' }))
  await act(async () => undefined)
  expect(view.container).toBeEmptyDOMElement()
  expect(mocks.toast).toHaveBeenCalledWith('Notificările sunt active.', {
    description: 'Le poți opri oricând din Profilul meu.',
  })
})

it('keeps the dashboard quiet while enabled but shows it when off or blocked', () => {
  mocks.state = { status: 'enabled', busy: false, error: null, pendingDisable: false }
  expect(mount(true).container).toBeEmptyDOMElement()
  cleanup()
  mocks.state = { status: 'denied', busy: false, error: null, pendingDisable: false }
  mount(true)
  expect(screen.getByRole('button', { name: 'Reîncearcă' })).toBeInTheDocument()
  cleanup()
  mocks.state = { status: 'enabled', busy: false, error: null, pendingDisable: false }
  mount()
  expect(screen.getByRole('button', { name: 'Dezactivează notificările' })).toBeInTheDocument()
})

it('reserves the dashboard slot while loading only when the browser cannot already be enabled', async () => {
  mocks.state = { status: 'loading', busy: false, error: null, pendingDisable: false }
  expect(mount(true).container).toBeEmptyDOMElement()
  cleanup()
  mocks.web = true
  mount(true)
  expect(
    await screen.findByRole('status', { name: 'Se încarcă setările notificărilor' }),
  ).toBeInTheDocument()
  expect(screen.queryByRole('button')).not.toBeInTheDocument()
  cleanup()
  mocks.granted = true
  expect(mount(true).container).toBeEmptyDOMElement()
})

it('shows a compact dashboard prompt with service consent and the activation button', async () => {
  mocks.web = true
  mount(true)
  const region = await screen.findByRole('region', { name: 'Notificări în browser' })
  expect(region).toHaveTextContent(/program, înscrieri, plăți, prezență și păreri/)
  expect(region).toHaveTextContent('Mesajele scrise de organizatori rămân în «Anunțuri».')
  expect(region).toHaveTextContent('când organizatorul modifică programul în Motion.')
  expect(region).toHaveTextContent(/Mesajul este generic/)
  expect(region).toHaveTextContent(/poți opri alertele/)
  expect(region).toContainElement(screen.getByRole('heading', { level: 2 }))
  expect(screen.getByRole('status')).toHaveTextContent('Notificările sunt oprite în acest browser.')
  expect(screen.getByRole('button', { name: 'Configurează alertele' })).toBeInTheDocument()
  expect(screen.queryByText(/Primești anunțuri de la organizatori/)).not.toBeInTheDocument()
  expect(mocks.prompt).not.toHaveBeenCalled()
})

it('reports a failed update on the dashboard with a retry', async () => {
  mocks.web = true
  mocks.state = {
    status: 'error',
    busy: false,
    error: 'Nu am putut actualiza notificările. Verifică internetul și reîncearcă.',
    pendingDisable: false,
  }
  mount(true)
  expect(await screen.findByRole('alert')).toHaveTextContent('Nu am putut actualiza notificările.')
  await act(async () => {
    fireEvent.click(screen.getByRole('button', { name: 'Reîncearcă' }))
  })
  expect(mocks.restore).toHaveBeenCalledExactlyOnceWith('parent')
})

it('shows the iPhone home-screen steps on the dashboard without an activation button', async () => {
  mocks.supported = false
  mocks.homeScreen = true
  mount(true)
  expect(await screen.findByRole('region', { name: 'Notificări pe iPhone' })).toBeInTheDocument()
  expect(screen.getByText(/Distribuie → „Adaugă pe ecranul principal”/)).toBeInTheDocument()
  expect(screen.queryByRole('button')).not.toBeInTheDocument()
})

it.each(['COACH', 'CLUB', 'ADMIN', 'PARENT'])(
  'requires an explicit web opt-in for %s',
  async (role) => {
    mocks.web = true
    mocks.role = role
    mount()
    expect(mocks.prompt).not.toHaveBeenCalled()
    expect(mocks.enable).not.toHaveBeenCalled()
    expect(await screen.findByText(/Notificări de serviciu opționale/)).toBeVisible()
    fireEvent.click(await screen.findByRole('button', { name: 'Configurează alertele' }))
    expect(screen.getByRole('alertdialog')).toHaveTextContent(/dispozitiv comun/)
    await act(async () => {
      expect(mocks.prompt).not.toHaveBeenCalled()
      expect(screen.getByRole('alertdialog')).toHaveTextContent(/ecranul blocat/)
      expect(screen.getByRole('link', { name: 'Confidențialitate' })).toHaveAttribute(
        'href',
        '/confidentialitate#alerte-browser',
      )
      fireEvent.click(screen.getByRole('button', { name: 'Activează alertele' }))
    })
    expect(mocks.prompt).toHaveBeenCalledTimes(1)
    expect(mocks.enable).toHaveBeenCalledExactlyOnceWith('parent')
  },
)

it.each(['COACH', 'CLUB', 'ADMIN', 'PARENT'])(
  'allows %s to decline reactivation and disable alerts',
  async (role) => {
    mocks.web = true
    mocks.granted = true
    mocks.role = role
    mocks.state = { status: 'error', busy: false, error: 'Reactivare', pendingDisable: false }
    mount()
    fireEvent.click(await screen.findByRole('button', { name: 'Configurează alertele' }))
    fireEvent.click(screen.getByRole('button', { name: 'Nu acum' }))
    expect(mocks.prompt).not.toHaveBeenCalled()
    expect(mocks.enable).not.toHaveBeenCalled()
    cleanup()
    mocks.state = { status: 'enabled', busy: false, error: null, pendingDisable: false }
    mount()
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Dezactivează notificările' }))
    })
    expect(mocks.disable).toHaveBeenCalledExactlyOnceWith('parent')
  },
)

it.each(['COACH', 'CLUB', 'ADMIN', 'PARENT'])(
  'keeps only opt-out when the gate closes for %s',
  async (role) => {
    mocks.web = true
    mocks.role = role
    mocks.gate.mockResolvedValue(false)
    mount()
    expect(await screen.findByText(/Activarea alertelor nu este disponibilă/)).toBeVisible()
    expect(screen.queryByText('Configurează alertele')).toBeNull()
    await act(async () => {
      fireEvent.click(screen.getByText('Dezactivează notificările'))
    })
    expect(mocks.disable).toHaveBeenCalledWith('parent')
    expect(mocks.prompt).not.toHaveBeenCalled()
  },
)

it('closes consent and checks again when a second account takes over the browser', async () => {
  mocks.web = true
  const client = new QueryClient()
  const view = () => (
    <QueryClientProvider client={client}>
      <PushSettingsCard />
    </QueryClientProvider>
  )
  const page = render(view())
  fireEvent.click(await screen.findByText('Configurează alertele'))
  mocks.account = 'second'
  mocks.gate.mockRejectedValueOnce(new Error('offline'))
  page.rerender(view())
  expect(screen.queryByRole('alertdialog')).toBeNull()
  expect(await screen.findByText(/Activarea alertelor nu este disponibilă/)).toBeVisible()
  expect(mocks.gate).toHaveBeenCalledTimes(2)
  expect(mocks.prompt).not.toHaveBeenCalled()
})

it('waits for server approval before offering consent and asks only on confirmation', async () => {
  mocks.web = true
  let allow!: (value: boolean) => void
  mocks.gate.mockReturnValueOnce(
    new Promise<boolean>((resolve) => {
      allow = resolve
    }),
  )
  mount()
  expect(screen.getByText('Se verifică disponibilitatea alertelor…')).toBeVisible()
  expect(screen.queryByText('Configurează alertele')).toBeNull()
  expect(mocks.prompt).not.toHaveBeenCalled()
  allow(true)
  fireEvent.click(await screen.findByText('Configurează alertele'))
  expect(mocks.prompt).not.toHaveBeenCalled()
  fireEvent.click(screen.getByText('Activează alertele'))
  expect(mocks.prompt).toHaveBeenCalledOnce()
  await act(async () => undefined)
})

it.each(['disabled', 'denied', 'error', 'enabled'] as const)(
  'offers account-wide stop even when this browser is %s',
  async (status) => {
    mocks.web = true
    mocks.state = { status, busy: false, error: null, pendingDisable: false }
    mount()
    expect(await screen.findByText(/Notificări de serviciu opționale/)).not.toHaveTextContent(
      'oferte',
    )
    fireEvent.click(screen.getByRole('button', { name: 'Dezactivează notificările' }))
    await waitFor(() => expect(mocks.disable).toHaveBeenCalledExactlyOnceWith('parent'))
    expect(mocks.prompt).not.toHaveBeenCalled()
  },
)

it('blocks permission during an automatic focus refetch before the server denies access', async () => {
  mocks.web = true
  const client = new QueryClient()
  render(
    <QueryClientProvider client={client}>
      <PushSettingsCard />
    </QueryClientProvider>,
  )
  fireEvent.click(await screen.findByText('Configurează alertele'))
  let finish!: (allowed: boolean) => void
  mocks.gate.mockImplementationOnce(
    () =>
      new Promise<boolean>((resolve) => {
        finish = resolve
      }),
  )
  const key = ['web-push-enabled', mocks.account, mocks.role]
  act(() => client.getQueryCache().onFocus())
  expect(client.getQueryState(key)).toMatchObject({
    fetchStatus: 'fetching',
    isInvalidated: false,
    data: true,
  })
  fireEvent.click(screen.getByText('Activează alertele'))
  finish(false)
  await screen.findByText(/Activarea alertelor nu este disponibilă/)
  expect(mocks.prompt).not.toHaveBeenCalled()
  expect(mocks.enable).not.toHaveBeenCalled()
})

it('rechecks the server result synchronously if consent is already open', async () => {
  mocks.web = true
  const client = new QueryClient()
  render(
    <QueryClientProvider client={client}>
      <PushSettingsCard />
    </QueryClientProvider>,
  )
  fireEvent.click(await screen.findByText('Configurează alertele'))
  const confirm = screen.getByText('Activează alertele')
  client.setQueryData(['web-push-enabled', mocks.account, mocks.role], false)
  fireEvent.click(confirm)
  expect(mocks.prompt).not.toHaveBeenCalled()
  await screen.findByText(/Activarea alertelor nu este disponibilă/)
  expect(mocks.enable).not.toHaveBeenCalled()
})

it.each([true, false])(
  'never claims success when stopping fails (pending %s)',
  async (pendingDisable) => {
    mocks.web = true
    mocks.gate.mockResolvedValue(false)
    mocks.disable.mockImplementationOnce(async () => {
      mocks.state = { status: 'error', busy: false, error: 'offline', pendingDisable }
    })
    mount()
    await screen.findByText(/Activarea alertelor nu este disponibilă/)
    fireEvent.click(screen.getByText('Dezactivează notificările'))
    expect(await screen.findByRole('alert')).toHaveTextContent('Nu am putut opri')
    expect(screen.queryByText('Notificări dezactivate.')).toBeNull()
    act(() => {
      mocks.state = { status: 'disabled', busy: false, error: null, pendingDisable: false }
      mocks.listeners.forEach((notify) => notify())
    })
    expect(screen.queryByRole('alert')).toBeNull()
    expect(screen.getByText('Notificări dezactivate.')).toBeVisible()
  },
)

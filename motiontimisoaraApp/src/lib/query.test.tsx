import { onlineManager, QueryClientProvider, useMutation } from '@tanstack/react-query'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, expect, test, vi } from 'vitest'
import { OFFLINE_ERROR } from './connection'
import { queryClient } from './query'

afterEach(() => {
  vi.restoreAllMocks()
  onlineManager.setOnline(true)
  queryClient.clear()
})

const send = vi.fn(async () => {})

function Action({ offline }: { offline?: boolean }) {
  const action = useMutation({ mutationFn: send, meta: { offline } })
  return (
    <>
      <button disabled={action.isPending} onClick={() => action.mutate()}>
        Trimite
      </button>
      {action.isError && <p role="alert">{action.error.message}</p>}
      {action.isSuccess && <p>Trimis</p>}
    </>
  )
}

function show(offline?: boolean) {
  send.mockReset().mockResolvedValue()
  render(
    <QueryClientProvider client={queryClient}>
      <Action offline={offline} />
    </QueryClientProvider>,
  )
  return screen.getByRole('button', { name: 'Trimite' })
}

test('an action pressed offline is never sent, not even when the network returns', async () => {
  const button = show()
  const connection = vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false)
  onlineManager.setOnline(false)
  await userEvent.click(button)
  expect(await screen.findByRole('alert')).toHaveTextContent(OFFLINE_ERROR)
  expect(button).toBeEnabled()

  connection.mockReturnValue(true)
  onlineManager.setOnline(true)
  await queryClient.resumePausedMutations()
  expect(send).not.toHaveBeenCalled()

  await userEvent.click(button)
  expect(await screen.findByText('Trimis')).toBeInTheDocument()
  expect(send).toHaveBeenCalledTimes(1)
})

test('an action is tried at once when only the query library believes it is offline', async () => {
  const button = show()
  onlineManager.setOnline(false)
  await userEvent.click(button)
  expect(await screen.findByText('Trimis')).toBeInTheDocument()
})

test('an action marked for offline use still runs', async () => {
  const button = show(true)
  vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false)
  onlineManager.setOnline(false)
  await userEvent.click(button)
  expect(await screen.findByText('Trimis')).toBeInTheDocument()
})

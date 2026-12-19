import { onlineManager, QueryClientProvider, useMutation } from '@tanstack/react-query'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, expect, test, vi } from 'vitest'
import { queryClient } from './query'

afterEach(() => {
  onlineManager.setOnline(true)
  queryClient.clear()
})

function Action({ send }: { send: () => Promise<void> }) {
  const action = useMutation({ mutationFn: send })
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

test('an action pressed offline fails at once and does not start when the network returns', async () => {
  const send = vi.fn(async () => {
    if (!onlineManager.isOnline()) throw new Error('Fără internet')
  })
  const user = userEvent.setup()
  onlineManager.setOnline(false)
  render(
    <QueryClientProvider client={queryClient}>
      <Action send={send} />
    </QueryClientProvider>,
  )
  const button = screen.getByRole('button', { name: 'Trimite' })
  await user.click(button)
  expect(await screen.findByRole('alert')).toHaveTextContent('Fără internet')
  expect(button).toBeEnabled()

  onlineManager.setOnline(true)
  await queryClient.resumePausedMutations()
  expect(send).toHaveBeenCalledTimes(1)
  expect(screen.queryByText('Trimis')).not.toBeInTheDocument()

  await user.click(button)
  expect(await screen.findByText('Trimis')).toBeInTheDocument()
  expect(send).toHaveBeenCalledTimes(2)
})

import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { afterEach, expect, test, vi } from 'vitest'
import { toast } from 'sonner'

import RulesFileField from './RulesFileField'
import { MESAJ_NU_E_POZA } from '@/lib/image-signature'
import { imageFile } from '@/test/image-files'

vi.mock('sonner', () => ({ toast: { error: vi.fn(), success: vi.fn() } }))

afterEach(() => vi.clearAllMocks())

function renderField(entityId?: string) {
  const upload = vi.fn().mockResolvedValue({
    storagePath: 'c1/x.jpg',
    name: 'x.jpg',
    contentType: 'image/jpeg',
    sizeBytes: 10,
  })
  const onLocalFile = vi.fn()
  render(
    <QueryClientProvider client={new QueryClient()}>
      <RulesFileField
        entityId={entityId}
        saved={null}
        localFile={null}
        onLocalFile={onLocalFile}
        upload={upload}
        remove={vi.fn()}
      />
    </QueryClientProvider>,
  )
  return { upload, onLocalFile }
}

test('a text file renamed .jpg is refused when picked, for a saved offer and a new one', async () => {
  const user = userEvent.setup({ applyAccept: false })
  const saved = renderField('c1')
  await user.upload(
    screen.getByLabelText('Fișierul regulamentului'),
    new File(['nu sunt o poza'], 'regulament.jpg', { type: 'image/jpeg' }),
  )
  await waitFor(() => expect(toast.error).toHaveBeenCalledWith(MESAJ_NU_E_POZA))
  expect(saved.upload).not.toHaveBeenCalled()
})

test('a text file renamed .jpg is not kept for a new offer either', async () => {
  const user = userEvent.setup({ applyAccept: false })
  const fresh = renderField()
  await user.upload(
    screen.getByLabelText('Fișierul regulamentului'),
    new File(['nu sunt o poza'], 'regulament.jpg', { type: 'image/jpeg' }),
  )
  await waitFor(() => expect(toast.error).toHaveBeenCalledWith(MESAJ_NU_E_POZA))
  expect(fresh.onLocalFile).not.toHaveBeenCalled()
})

test('a real photo and a PDF are accepted as before', async () => {
  const user = userEvent.setup()
  const { upload } = renderField('c1')
  const poza = imageFile('regulament.jpg')
  await user.upload(screen.getByLabelText('Fișierul regulamentului'), poza)
  await waitFor(() => expect(upload).toHaveBeenCalledWith('c1', poza))
  const pdf = new File(['%PDF-1.4'], 'regulament.pdf', { type: 'application/pdf' })
  await user.upload(screen.getByLabelText('Fișierul regulamentului'), pdf)
  await waitFor(() => expect(upload).toHaveBeenCalledWith('c1', pdf))
  expect(toast.error).not.toHaveBeenCalled()
})

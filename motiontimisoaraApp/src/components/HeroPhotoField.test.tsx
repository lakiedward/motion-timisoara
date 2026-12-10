import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { toast } from 'sonner'

import { HeroPhotoField } from './HeroPhotoField'
import { MESAJ_NU_E_POZA } from '@/lib/image-signature'
import { imageFile } from '@/test/image-files'

vi.mock('sonner', () => ({ toast: { error: vi.fn(), success: vi.fn() } }))
vi.mock('@/lib/galerie', () => ({ galeriaSeDeschideNativ: () => false, alegeDinGalerie: vi.fn() }))

beforeEach(() => {
  vi.stubGlobal(
    'URL',
    Object.assign(URL, { createObjectURL: () => 'blob:x', revokeObjectURL: vi.fn() }),
  )
})

afterEach(() => {
  vi.unstubAllGlobals()
  vi.clearAllMocks()
})

test('a text file renamed .jpg is refused when picked, before any save', async () => {
  const onFile = vi.fn()
  render(<HeroPhotoField savedUrl={null} error={null} onFile={onFile} />)

  await userEvent.upload(
    screen.getByLabelText('Poza din capul paginii'),
    new File(['nu sunt o poza'], 'notite.jpg', { type: 'image/jpeg' }),
  )

  await waitFor(() => expect(toast.error).toHaveBeenCalledWith(MESAJ_NU_E_POZA))
  expect(onFile).not.toHaveBeenCalled()
  expect(screen.queryByRole('img')).not.toBeInTheDocument()
})

test('a real photo is accepted and previewed', async () => {
  const onFile = vi.fn()
  const { container } = render(<HeroPhotoField savedUrl={null} error={null} onFile={onFile} />)
  const poza = imageFile('hero.jpg')

  await userEvent.upload(screen.getByLabelText('Poza din capul paginii'), poza)

  await waitFor(() => expect(onFile).toHaveBeenCalledWith(poza))
  expect(container.querySelector('img')).toHaveAttribute('src', 'blob:x')
  expect(toast.error).not.toHaveBeenCalled()
})

import { fireEvent, screen, waitFor } from '@testing-library/react'
import { expect } from 'vitest'

import { imageFile } from './image-files'

export async function puneHeroValid(file: File = imageFile('hero.jpg')) {
  const input = screen.getByLabelText('Poza din capul paginii')
  fireEvent.change(input, { target: { files: [file] } })
  await waitFor(() => expect(input.closest('label')).toHaveTextContent('Schimbă poza'))
}

import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { expect, test, vi } from 'vitest'

import ConnectedAssistantsLink from './ConnectedAssistantsLink'

test('the header link scrolls to the section and moves focus to it', async () => {
  const scrollIntoView = vi.fn()
  Element.prototype.scrollIntoView = scrollIntoView
  render(
    <>
      <ConnectedAssistantsLink />
      <section id="asistenti-conectati" tabIndex={-1} aria-label="Asistenți conectați" />
    </>,
  )
  const link = screen.getByRole('link', { name: 'Asistenți AI conectați' })
  expect(link).toHaveAttribute('href', '#asistenti-conectati')
  await userEvent.click(link)
  expect(scrollIntoView).toHaveBeenCalledWith({ behavior: 'smooth', block: 'start' })
  expect(screen.getByRole('region', { name: 'Asistenți conectați' })).toHaveFocus()
})

import { render, screen } from '@testing-library/react'
import { afterEach, expect, test, vi } from 'vitest'

import { ConfirmDialog } from './confirm-dialog'

afterEach(() => {
  vi.restoreAllMocks()
})

function renderDialog(description?: string) {
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
  render(
    <ConfirmDialog
      open
      onOpenChange={() => {}}
      title="Ștergi?"
      description={description}
      confirmLabel="Șterge"
      onConfirm={() => {}}
    />,
  )
  return { dialog: screen.getByRole('alertdialog', { name: 'Ștergi?' }), warn }
}

test('links the description when one is given', () => {
  const { dialog, warn } = renderDialog('Acțiunea este ireversibilă.')
  expect(dialog).toHaveAccessibleDescription('Acțiunea este ireversibilă.')
  expect(warn).not.toHaveBeenCalledWith(expect.stringContaining('aria-describedby'))
})

test('opts out of a description without a Radix warning when none is given', () => {
  const { dialog, warn } = renderDialog()
  expect(dialog).not.toHaveAttribute('aria-describedby')
  expect(warn).not.toHaveBeenCalledWith(expect.stringContaining('aria-describedby'))
})

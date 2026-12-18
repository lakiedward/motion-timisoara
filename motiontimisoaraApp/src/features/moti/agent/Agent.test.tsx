import { fireEvent, render, screen } from '@testing-library/react'
import { beforeEach, expect, test, vi } from 'vitest'
import { Agent } from './Agent'
import { valid } from './proposal'
const click = (s: string) => fireEvent.click(screen.getByText(s))
const fill = (s: string, value: string) =>
  fireEvent.change(screen.getByLabelText(s), { target: { value } })
const view = (role = 'CLUB', account = 'a', user = 'u') => (
  <Agent role={role} account={account} user={user} />
)
beforeEach(() => {
  localStorage.clear()
  sessionStorage.clear()
  vi.stubGlobal(
    'URL',
    Object.assign(URL, { createObjectURL: () => 'blob:test', revokeObjectURL: () => {} }),
  )
})
test.each(['Tabără', 'Curs', 'Activitate'])('reviews, saves, edits and deletes %s', (kind) => {
  render(view())
  fill('Ce pregătim?', '30 de locuri, 1.500 lei, avans 30%')
  click(kind)
  if (kind === 'Tabără')
    expect(screen.getByText(/Avans 450,00 lei · Rest 1.050,00 lei/)).toBeTruthy()
  fill('Titlu', 'Înot')
  fill('Locație', 'Bazin')
  fill('Mesaj nou', 'Program: luni 18')
  click('Aplică · 0,10')
  expect(screen.getByText('Verifică oferta')).toBeDisabled()
  fireEvent.change(screen.getByLabelText('Copertă și galerie'), {
    target: { files: [new File(['a'], 'a.png', { type: 'image/png' })] },
  })
  fireEvent.change(screen.getByLabelText(/Regulament PDF/), {
    target: { files: [new File(['a'], 'r.pdf', { type: 'application/pdf' })] },
  })
  click('Verifică oferta')
  click('Anulează')
  click('Verifică oferta')
  click('Confirm salvarea')
  click('Editează')
  fill('Titlu', 'Înot 2')
  click('Verifică oferta')
  expect(screen.getByText('r.pdf')).toBeTruthy()
  expect(screen.getByText('luni 18')).toBeTruthy()
  click('Confirm salvarea')
  click('Șterge')
  click('Anulează')
  click('Șterge')
  const time = vi.spyOn(Date, 'now').mockReturnValue(Date.now() + 61000)
  click('Confirm ștergerea')
  time.mockRestore()
  expect(screen.getByText(/Confirmarea a expirat/)).toBeTruthy()
  click('Șterge')
  click('Confirm ștergerea')
  expect(screen.queryByText('Înot 2')).toBeNull()
})
test('isolates approved locations and refuses other roles', () => {
  const { rerender } = render(view())
  fill('Preferință locație', 'Sala Centrală')
  click('Memorează')
  click('Chat nou')
  click('Curs')
  expect(screen.getByLabelText('Locație')).toHaveValue('Sala Centrală')
  for (const next of [view('COACH', 'b'), view('CLUB', 'a', 'other')]) {
    rerender(next)
    click('Curs')
    expect(screen.getByLabelText('Locație')).toHaveValue('')
  }
  rerender(view())
  click('Uită locația')
  click('Curs')
  expect(screen.getByLabelText('Locație')).toHaveValue('')
  rerender(view('ADMIN'))
  expect(screen.queryByText('Chat nou')).toBeNull()
})
test('rejects invalid files and stops at budget', () => {
  expect(valid(new File(['x'], 'a.exe', { type: 'image/png' }), false)).toBe(false)
  render(view())
  for (let i = 0; i < 10; i++) {
    click('Curs')
    click('Chat nou')
  }
  expect(screen.getByText('Curs')).toBeDisabled()
})

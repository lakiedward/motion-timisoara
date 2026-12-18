import { fireEvent, render, screen } from '@testing-library/react'
import { beforeEach, expect, test, vi } from 'vitest'
import { Agent } from './Agent'
import { valid, plan, missing } from './proposal'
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
  click('Chat nou')
  click('Rămân')
  expect(screen.getByLabelText('Titlu')).toHaveValue('Înot')
  expect(screen.getByText('r.pdf')).toBeTruthy()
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
    click('Renunț')
  }
  expect(screen.getByText('Curs')).toBeDisabled()
})

test('time does not override location and explicit venue wins', () => {
  for (const input of ['luni la 18:00', 'la ora 18', 'la 18']) {
    const { args } = plan('save_course', input, 'Bazin')
    expect(args.location).toBe('Bazin')
    expect(args.schedule).toContain('18')
  }
  expect(plan('save_course', 'la Sala Mare la 18:00', 'Bazin').args.location).toBe('Sala Mare')
})
test('only asks for the field requiring correction', () => {
  const course = plan('save_course', '', '')
  expect(missing(course)).toContain('prețul')
  expect(missing(course)).not.toContain('avans')
  const camp = plan('save_camp', '100 lei', '')
  for (const percent of ['0', '100', '101', '0.5']) {
    camp.args.percent = percent
    expect(missing(camp)).toContain('avansul')
    expect(missing(camp)).not.toContain('prețul')
  }
  camp.args.price = '0.01'
  camp.args.percent = '30'
  expect(missing(camp)).toContain('avansul')
  camp.args.price = ''
  expect(missing(camp)).toContain('prețul')
})
test('retains all gallery items and full rules, renews consent after a cover change', () => {
  render(view())
  expect(screen.getByText(/Locația rămâne în acest browser/)).toBeTruthy()
  fill('Ce pregătim?', '30 de locuri, 1.500 lei, avans 30%')
  click('Tabără')
  fill('Titlu', 'Înot')
  fill('Program', 'Luni')
  fill('Locație', 'Bazin')
  const rules = 'A'.repeat(8000)
  fill('Regulament', rules)
  fireEvent.change(screen.getByLabelText('Copertă și galerie'), {
    target: {
      files: Array.from(
        { length: 13 },
        (_, i) => new File(['a'], i + '.png', { type: 'image/png' }),
      ),
    },
  })
  const box = screen.getByLabelText(/acordul scris al părinților/)
  fireEvent.click(box)
  fireEvent.click(screen.getByLabelText('Fă copertă'))
  expect(box).not.toBeChecked()
  expect(screen.getByText('Verifică oferta')).toBeDisabled()
  fireEvent.click(box)
  click('Verifică oferta')
  expect(screen.getByText('Galerie 12 · 12.png')).toBeTruthy()
  expect(screen.getByText('Copertă · 1.png')).toBeTruthy()
  click('Vezi tot · Regulament')
  expect(screen.getByText(rules)).toBeVisible()
  click('Anulează')
  expect(screen.getByLabelText('Regulament')).toHaveValue(rules)
})
test.each(['COACH', 'CLUB'])('keeps Monday and venue after price correction for %s', (role) => {
  render(view(role))
  fill('Ce pregătim?', 'luni la 18 la Sala Mare')
  click('Curs')
  fill('Mesaj nou', 'Preț: 65')
  click('Aplică · 0,10')
  expect(screen.getByLabelText('Program')).toHaveValue('luni la 18:00')
  expect(screen.getByLabelText('Locație')).toHaveValue('Sala Mare')
  expect(screen.getByLabelText('Preț (lei)')).toHaveValue('65')
  for (const message of ['luni la 18, la Sala Mare', 'luni la 18:00, la Sala Mare']) {
    expect(plan('save_course', message, '').args).toMatchObject({
      schedule: 'luni la 18:00',
      location: 'Sala Mare',
    })
  }
  click('Chat nou')
  click('Renunț')
  fill('Ce pregătim?', 'Tabără 1500 lei, avans 100%')
  click('Tabără')
  const field = screen.getByRole('textbox', { name: /Avans/ })
  expect(field).toHaveAccessibleDescription('Introdu un procent întreg între 1 și 99.')
  fireEvent.change(field, { target: { value: '99' } })
  expect(screen.queryByRole('alert')).toBeNull()
})

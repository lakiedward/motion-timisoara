import { render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'

import AccountDeletionPage from './AccountDeletionPage'

test('pagina publică explică pașii, ce se șterge și ce rămâne', () => {
  render(
    <MemoryRouter>
      <AccountDeletionPage />
    </MemoryRouter>,
  )
  expect(screen.getByRole('heading', { level: 1, name: 'Ștergerea contului' })).toBeInTheDocument()
  expect(screen.getByRole('link', { name: 'Intră în cont și șterge-l' })).toHaveAttribute(
    'href',
    '/account/profile#sterge-contul',
  )
  expect(screen.getByRole('heading', { name: /Ce se șterge/ })).toBeInTheDocument()
  expect(screen.getByText(/Plățile făcute și facturile/)).toBeInTheDocument()
  expect(document.getElementById('ce-pastram')).toHaveTextContent(
    'Înscrierile și prezența la ședințe, fără numele copiilor, ca evidență a clubului. Din data nașterii rămâne doar anul',
  )
  expect(document.getElementById('ce-pastram')).toHaveTextContent(
    'până la 30 de zile de la marcare, apoi se șterg automat',
  )
  expect(document.getElementById('ce-pastram')).toHaveTextContent(
    'Evidențele păstrate rămân legate între ele printr-un cod intern, fără numele, emailul și telefonul din cont.',
  )
  expect(document.body).not.toHaveTextContent('doar cât cere legea')
  expect(screen.getByRole('link', { name: 'pagina de contact' })).toHaveAttribute(
    'href',
    '/contact',
  )
})

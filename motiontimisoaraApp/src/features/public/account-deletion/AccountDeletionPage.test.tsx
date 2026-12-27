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
  expect(document.getElementById('ce-pastram')).toHaveTextContent(
    'Plățile făcute și facturile, cu datele de facturare și, la plata cu cardul, marca și ultimele patru cifre ale cardului, cât cere legislația contabilă și fiscală',
  )
  expect(document.getElementById('ce-pastram')).toHaveTextContent(
    'Înscrierile, prezența, sosirea și plecarea din tabără și rezultatele la concursuri, fără numele tău sau al copiilor, ca evidență a organizatorului. Din data nașterii copiilor rămâne doar anul. La concursuri rămâne și vârsta de la înscriere, iar data nașterii adultului înscris se șterge',
  )
  expect(document.getElementById('ce-pastram')).toHaveTextContent(
    'Dovada că ai acceptat termenii și regulamentul: oferta, înscrierile, metoda de plată, versiunea sau textul acceptat, data și ora',
  )
  expect(document.getElementById('ce-pastram')).toHaveTextContent(
    'Mesajele trimise prin formularul de contact, cu numele și emailul scrise în ele, până ne ceri să le ștergem',
  )
  expect(document.getElementById('ce-pastram')).toHaveTextContent(
    'Plățile cu cardul începute sau eșuate, fără numele și emailul tău, ca să putem restitui banii dacă se încasează totuși',
  )
  expect(document.getElementById('ce-pastram')).toHaveTextContent(
    'Jurnalele de autentificare, care pot conține emailul tău, cel mult 7 zile, pentru securitate',
  )
  expect(document.getElementById('ce-pastram')).toHaveTextContent(
    'Înscrierile, prezența, rezultatele, dovada acceptării și plățile cu cardul începute sau eșuate nu au încă un termen automat de ștergere: le păstrăm ca evidență, ca să putem răspunde la o reclamație sau să restituim banii. Poți cere oricând ștergerea lor din pagina de contact. Dacă trebuie să păstrăm ceva pentru lege, o înscriere activă sau plătită, o participare, o reclamație, o restituire ori o plată deschisă, îți spunem de ce și până când sau când verificăm din nou.',
  )
  expect(document.getElementById('ce-pastram')).toHaveTextContent(
    'până la 30 de zile de la marcare, apoi se șterg automat',
  )
  expect(document.getElementById('ce-pastram')).toHaveTextContent(
    'Evidențele păstrate rămân legate între ele printr-un cod intern, fără numele, emailul și telefonul din cont.',
  )
  expect(document.getElementById('ce-pastram')).toHaveTextContent(
    'Plățile încasate, inclusiv cele restituite, și facturile păstrează datele de facturare.',
  )
  expect(document.body).not.toHaveTextContent('doar cât cere legea')
  expect(screen.getByRole('link', { name: 'pagina de contact' })).toHaveAttribute(
    'href',
    '/contact',
  )
})

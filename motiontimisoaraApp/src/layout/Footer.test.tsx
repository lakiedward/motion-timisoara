import { render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'

import { Footer } from './Footer'

test('subsolul arată operatorul, ANPC și cookie-urile', () => {
  render(
    <MemoryRouter>
      <Footer />
    </MemoryRouter>,
  )
  expect(
    screen.getByText(
      /TITUS CLUB SWIM&FUN S\.R\.L\. · CUI 49252540 · J35\/4752\/2023 · Str\. Arieș nr\. 2, Ghiroda, Timiș/,
    ),
  ).toBeInTheDocument()
  expect(screen.getByRole('link', { name: 'ANPC' })).toHaveAttribute('href', 'https://anpc.ro')
  expect(screen.getByRole('link', { name: 'Cookie-uri' })).toHaveAttribute(
    'href',
    '/confidentialitate#cookie-uri',
  )
})

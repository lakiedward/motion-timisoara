import { useEffect, useState } from 'react'
import { act, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { createMemoryRouter, Link, Outlet, RouterProvider, useSearchParams } from 'react-router-dom'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'

import { ScrollToTop } from './ScrollToTop'

beforeEach(() => {
  vi.spyOn(window, 'scrollTo').mockImplementation(() => {})
  Element.prototype.scrollIntoView = vi.fn()
})

afterEach(() => vi.restoreAllMocks())

function ListPage() {
  const [, setSearchParams] = useSearchParams()
  return (
    <>
      <h1>Tabere</h1>
      <Link to="/tabere/demo">Tabăra demo</Link>
      <Link to="/tabere#program">Program</Link>
      <Link to="/legal#cookie-uri">Cookie-uri</Link>
      <button type="button" onClick={() => setSearchParams({ sport: 'inot' })}>
        Înot
      </button>
    </>
  )
}

function LegalStub() {
  const [ready, setReady] = useState(false)
  useEffect(() => {
    const timer = setTimeout(() => setReady(true), 120)
    return () => clearTimeout(timer)
  }, [])
  return ready ? <section id="cookie-uri">Cookie-uri și stocare locală</section> : <p>Se încarcă</p>
}

function renderRouter() {
  const router = createMemoryRouter(
    [
      {
        element: (
          <>
            <ScrollToTop />
            <Outlet />
          </>
        ),
        children: [
          { path: '/tabere', element: <ListPage /> },
          { path: '/tabere/:slug', element: <h1>Detaliu tabără</h1> },
          { path: '/legal', element: <LegalStub /> },
        ],
      },
    ],
    { initialEntries: ['/tabere'] },
  )
  render(<RouterProvider router={router} />)
  return router
}

test('opening a detail page starts at the top', async () => {
  renderRouter()
  expect(window.scrollTo).not.toHaveBeenCalled()
  await userEvent.click(screen.getByRole('link', { name: 'Tabăra demo' }))
  expect(await screen.findByRole('heading', { name: 'Detaliu tabără' })).toBeInTheDocument()
  expect(window.scrollTo).toHaveBeenCalledExactlyOnceWith(0, 0)
})

test('going back leaves the list position to the browser', async () => {
  const router = renderRouter()
  await userEvent.click(screen.getByRole('link', { name: 'Tabăra demo' }))
  vi.mocked(window.scrollTo).mockClear()
  await act(() => router.navigate(-1))
  expect(await screen.findByRole('heading', { name: 'Tabere' })).toBeInTheDocument()
  expect(window.scrollTo).not.toHaveBeenCalled()
})

test('filters keep the scroll position and an in-page anchor does not jump to the top', async () => {
  renderRouter()
  await userEvent.click(screen.getByRole('button', { name: 'Înot' }))
  await userEvent.click(screen.getByRole('link', { name: 'Program' }))
  expect(window.scrollTo).not.toHaveBeenCalled()
})

test('a link to a section of another page scrolls to it once it appears', async () => {
  renderRouter()
  await userEvent.click(screen.getByRole('link', { name: 'Cookie-uri' }))
  const section = await screen.findByText('Cookie-uri și stocare locală')
  await waitFor(() => expect(section.scrollIntoView).toHaveBeenCalledTimes(1))
  expect(window.scrollTo).not.toHaveBeenCalled()
})

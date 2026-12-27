import { fireEvent, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { createMemoryRouter, Outlet, RouterProvider } from 'react-router-dom'

import CampFormPage from '@/features/camps/CampFormPage'
import ClubActivitiesPage from '@/features/club/ClubActivitiesPage'
import ClubCourseFormPage from '@/features/club/ClubCourseFormPage'
import ActivityFormPage from '@/features/coach/ActivityFormPage'
import CourseFormPage from '@/features/coach/CourseFormPage'
import { MotiButton } from '@/features/moti/MotiButton'
import { MotiProvider } from '@/features/moti/MotiProvider'

export function start(path: string) {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  const router = createMemoryRouter(
    [
      {
        element: (
          <MotiProvider>
            <MotiButton />
            <button onClick={() => void router.navigate('/coach')}>Pleacă</button>
            <Outlet />
          </MotiProvider>
        ),
        children: [
          { path: '/coach', element: <p>Panou antrenor</p> },
          { path: '/club', element: <p>Panou club</p> },
          { path: '/coach/courses/new', element: <CourseFormPage /> },
          { path: '/coach/activities/new', element: <ActivityFormPage /> },
          { path: '/coach/camps/new', element: <CampFormPage baza="/coach/camps" /> },
          { path: '/club/courses/new', element: <ClubCourseFormPage /> },
          { path: '/club/activities/new', element: <ClubActivitiesPage /> },
          { path: '/club/camps/new', element: <CampFormPage baza="/club/camps" /> },
          { path: '*', element: <p>Altă pagină</p> },
        ],
      },
    ],
    { initialEntries: [path] },
  )
  const tree = () => (
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>
  )
  const view = render(tree())
  return { router, queryClient, refresh: () => view.rerender(tree()) }
}

export const user = userEvent.setup()

export async function openOffer() {
  await user.click(screen.getByRole('button', { name: 'Ajutor' }))
  await screen.findByRole('textbox', { name: 'Mesaj pentru Moti' })
}
export async function write(text: string) {
  fireEvent.change(screen.getByRole('textbox', { name: 'Mesaj pentru Moti' }), {
    target: { value: text },
  })
  await user.click(screen.getByRole('button', { name: 'Trimite' }))
}
export const course =
  'Creează un curs de înot „Delfinii”, la Sala Mare, joi 17:00-18:00, 12 locuri, 50 lei, descriere: Lecții în apă'

import { Navigate, type RouteObject } from 'react-router-dom'

import AdminSubscriptionsPage from '@/features/admin/subscriptions/AdminSubscriptionsPage'
import ClubSubscriptionPage from '@/features/club/subscription/ClubSubscriptionPage'
import CoachSubscriptionPage from '@/features/coach/subscription/CoachSubscriptionPage'
import PricingPage from '@/features/public/pricing/PricingPage'
import { subscriptionSalesAllowed } from '@/lib/store-compliance'
import { pageTitle } from '@/lib/page-title'

const SUBSCRIPTION_ROUTES: RouteObject[] = [
  { path: '/preturi', element: <PricingPage />, handle: pageTitle('Prețuri') },
]

const CLUB_SUBSCRIPTION_ROUTES: RouteObject[] = [
  { path: '/club/abonament', element: <ClubSubscriptionPage /> },
]

const COACH_SUBSCRIPTION_ROUTES: RouteObject[] = [
  { path: '/coach/abonament', element: <CoachSubscriptionPage /> },
]

export const ADMIN_SUBSCRIPTION_ROUTES: RouteObject[] = [
  {
    path: '/admin/subscriptions',
    element: <AdminSubscriptionsPage />,
    handle: pageTitle('Abonamente'),
  },
]

function offeredOrRedirect(routes: RouteObject[], fallback: string): RouteObject[] {
  if (subscriptionSalesAllowed()) return routes
  return routes.map(({ path }) => ({ path, element: <Navigate to={fallback} replace /> }))
}

export function publicSubscriptionRoutes(): RouteObject[] {
  return offeredOrRedirect(SUBSCRIPTION_ROUTES, '/')
}

export function coachSubscriptionRoutes(): RouteObject[] {
  return offeredOrRedirect(COACH_SUBSCRIPTION_ROUTES, '/coach')
}

export function clubSubscriptionRoutes(): RouteObject[] {
  return offeredOrRedirect(CLUB_SUBSCRIPTION_ROUTES, '/club')
}

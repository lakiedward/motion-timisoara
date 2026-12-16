import { matchPath } from 'react-router-dom'

import type { MotiScreen } from '../../../../supabase/functions/_shared/moti/catalog'

const PATTERNS: readonly (readonly [string, MotiScreen])[] = [
  ['/:portal', 'dashboard'],
  ['/:portal/courses', 'courses'],
  ['/:portal/courses/new', 'course-form'],
  ['/:portal/courses/:id/edit', 'course-form'],
  ['/:portal/activities', 'activities'],
  ['/:portal/activities/new', 'activity-form'],
  ['/:portal/activities/:id/edit', 'activity-form'],
  ['/:portal/camps', 'camps'],
  ['/:portal/camps/new', 'camp-form'],
  ['/:portal/camps/:id/edit', 'camp-form'],
  ['/:portal/camps/:id/enrolled', 'camp-enrolled'],
  ['/:portal/competitions', 'competitions'],
  ['/:portal/competitions/new', 'competition-form'],
  ['/:portal/competitions/:id/edit', 'competition-form'],
  ['/:portal/competitions/:id/results', 'competition-results'],
  ['/:portal/locations', 'locations'],
  ['/:portal/locations/new', 'location-form'],
  ['/:portal/locations/:id/edit', 'location-form'],
  ['/:portal/attendance', 'attendance'],
  ['/:portal/attendance/entrance-code', 'entrance-code'],
  ['/:portal/children/:id/qr', 'child-qr'],
  ['/:portal/payments', 'payments'],
  ['/:portal/stripe', 'stripe'],
  ['/:portal/abonament', 'subscription'],
  ['/:portal/announcements', 'announcements'],
  ['/:portal/pareri', 'feedback'],
  ['/:portal/pareri/:kind/:id', 'feedback'],
  ['/:portal/coaches', 'coaches'],
  ['/:portal/profile', 'profile'],
]

export function screenForPath(pathname: string): MotiScreen {
  const portal = pathname.split('/')[1]
  if (portal !== 'coach' && portal !== 'club') return 'other'
  const found = PATTERNS.find(([pattern]) => matchPath(pattern, pathname))
  return found ? found[1] : 'other'
}

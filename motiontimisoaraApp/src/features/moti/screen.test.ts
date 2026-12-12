import { expect, test } from 'vitest'

import { screenForPath } from './screen'

test.each([
  ['/club', 'dashboard'],
  ['/coach/locations/new', 'location-form'],
  ['/club/courses/abc/edit', 'course-form'],
  ['/coach/attendance/entrance-code', 'entrance-code'],
  ['/club/camps/x/enrolled', 'camp-enrolled'],
  ['/coach/abonament', 'subscription'],
  ['/account', 'other'],
  ['/cursuri/123', 'other'],
])('%s is the %s screen', (path, screen) => {
  expect(screenForPath(path)).toBe(screen)
})

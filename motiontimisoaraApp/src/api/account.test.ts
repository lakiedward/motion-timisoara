import { beforeEach, expect, test, vi } from 'vitest'

import { getMyEnrollments } from './account'

const tables: string[] = []
const filters: string[] = []
const responses = new Map<string, { data: unknown; error: unknown }>()

vi.mock('@/lib/supabase', () => ({
  supabase: {
    auth: {
      getUser: async () => ({ data: { user: { id: 'parent-1' } }, error: null }),
    },
    rpc: async (name: string) => {
      tables.push(name)
      return responses.get(name) ?? { data: [], error: null }
    },
    from(name: string) {
      tables.push(name)
      const current = name
      const api: Record<string, unknown> = {}
      const chain = () => api
      for (const method of ['select', 'order', 'in', 'eq', 'gte']) api[method] = chain
      api.or = (filter: string) => {
        filters.push(filter)
        return api
      }
      api.then = (resolve: (value: unknown) => unknown) =>
        Promise.resolve(resolve(responses.get(current) ?? { data: [], error: null }))
      return api
    },
  },
}))

const enrollment = (kind: string, entityId: string, id = entityId) => ({
  id,
  kind,
  entity_id: entityId,
  status: 'ACTIVE',
  child_id: 'child-1',
  adult_profile_id: null,
  created_at: '2026-09-22T00:00:00Z',
  child: { id: 'child-1', name: 'Copil' },
  payments: [],
})

beforeEach(() => {
  tables.length = 0
  filters.length = 0
  responses.clear()
  responses.set('my_child_ids', { data: ['child-1'], error: null })
})

test('an empty enrollment list does not look up offer titles', async () => {
  responses.set('enrollments', { data: [], error: null })
  expect(await getMyEnrollments()).toEqual([])
  expect(tables).toEqual(['my_child_ids', 'enrollments'])
  expect(filters).toEqual(['adult_profile_id.eq.parent-1,child_id.in.(child-1)'])
})

test('camp, course and activity titles and links come from the matching offer', async () => {
  responses.set('enrollments', {
    data: [
      enrollment('CAMP', 'camp-1', 'e-camp'),
      enrollment('COURSE', 'course-1', 'e-course'),
      enrollment('ACTIVITY', 'activity-1', 'e-activity'),
      enrollment('CAMP', 'missing', 'e-missing'),
    ],
    error: null,
  })
  responses.set('camps', {
    data: [{ id: 'camp-1', title: '  Tabără audit 152  ', slug: 'tabara-audit-152' }],
    error: null,
  })
  responses.set('courses', { data: [{ id: 'course-1', name: 'Curs de înot' }], error: null })
  responses.set('course_occurrences', {
    data: [
      { course_id: 'course-1', starts_at: '2026-10-22T14:00:00Z' },
      { course_id: 'course-1', starts_at: '2026-10-29T14:00:00Z' },
    ],
    error: null,
  })
  responses.set('activities', {
    data: [{ id: 'activity-1', name: 'Activitate de ciclism' }],
    error: null,
  })
  const rows = await getMyEnrollments()
  expect(rows.map((row) => row.offerTitle)).toEqual([
    'Tabără audit 152',
    'Curs de înot',
    'Activitate de ciclism',
    null,
  ])
  expect(rows.map((row) => row.offerPath)).toEqual([
    '/tabere/tabara-audit-152',
    '/cursuri/course-1',
    '/activitati/activity-1',
    null,
  ])
  expect(rows[1]?.offer?.schedule).toEqual({ type: 'session', startsAt: '2026-10-22T14:00:00Z' })
  expect(tables).toEqual([
    'my_child_ids',
    'enrollments',
    'camps',
    'courses',
    'course_occurrences',
    'activities',
  ])
})

test('a participant without children only requests their own adult enrollments', async () => {
  responses.set('my_child_ids', { data: [], error: null })
  expect(await getMyEnrollments()).toEqual([])
  expect(filters).toEqual(['adult_profile_id.eq.parent-1'])
})

test('a failed offer lookup keeps the enrollment page in its error state', async () => {
  responses.set('enrollments', { data: [enrollment('CAMP', 'camp-1')], error: null })
  responses.set('camps', { data: null, error: { message: 'unavailable' } })
  await expect(getMyEnrollments()).rejects.toMatchObject({ message: 'unavailable' })
})

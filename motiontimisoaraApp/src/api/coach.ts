import { supabase } from '@/lib/supabase'
import { attendancePackageNote, type ExpiringPackage } from '@/lib/course-packages/package-expiry'
import { civilDateInZone } from '@/lib/course-program/occurrences'
import { COURSE_TIME_ZONE } from '@/lib/course-program/recurrence'
import type { Tables } from '@/lib/database.types'
import { regenerateCourseOccurrences } from '@/api/course-occurrences'
import type { ClubLocation } from '@/api/club'
import { countActivityEnrollments } from '@/api/activities/admin-activities'

export type CoachCourse = Tables<'courses'> & {
  sport: Pick<Tables<'sports'>, 'id' | 'code' | 'name'> | null
  location: Pick<Tables<'locations'>, 'id' | 'name' | 'city'> | null
}

async function uid(): Promise<string> {
  const {
    data: { session },
  } = await supabase.auth.getSession()
  if (!session) throw new Error('Not authenticated')
  return session.user.id
}

export async function getMyCourses(): Promise<CoachCourse[]> {
  const coachId = await uid()
  const { data, error } = await supabase
    .from('courses')
    .select('*, sport:sports(id,code,name), location:locations(id,name,city)')
    .eq('coach_id', coachId)
    .order('name')
  if (error) throw error
  return (data ?? []) as unknown as CoachCourse[]
}

export async function getCourseById(id: string): Promise<Tables<'courses'> | null> {
  const { data, error } = await supabase.from('courses').select('*').eq('id', id).maybeSingle()
  if (error?.code === '22P02') return null
  if (error) throw error
  return data
}

async function ofertaAreInscrieri(kind: 'COURSE' | 'ACTIVITY' | 'CAMP', entityId: string) {
  const { count, error } = await supabase
    .from('enrollments')
    .select('id', { count: 'exact', head: true })
    .eq('kind', kind)
    .eq('entity_id', entityId)
    .in('status', ['ACTIVE', 'PENDING'])
  if (error) throw error
  return (count ?? 0) > 0
}

export function cursulAreInscrieri(courseId: string): Promise<boolean> {
  return ofertaAreInscrieri('COURSE', courseId)
}

export function activitateaAreInscrieri(activityId: string): Promise<boolean> {
  return ofertaAreInscrieri('ACTIVITY', activityId)
}

export function tabaraAreInscrieri(campId: string): Promise<boolean> {
  return ofertaAreInscrieri('CAMP', campId)
}

export interface CourseFormInput {
  currency: 'RON' | 'EUR'
  eur_ron_rate_micros: number | null
  name: string
  sport_id: string
  location_id: string
  level: string | null
  age_from: number | null
  age_to: number | null
  capacity: number | null
  price_per_session: number
  description: string | null
  recurrence_rule: string
}

export async function createCourse(
  input: CourseFormInput,
  active = true,
): Promise<Tables<'courses'>> {
  const coachId = await uid()
  const { data, error } = await supabase
    .from('courses')
    .insert({
      ...input,
      coach_id: coachId,
      price: input.price_per_session,
      active,
    })
    .select()
    .single()
  if (error) throw error
  try {
    await regenerateCourseOccurrences(data.id, input.recurrence_rule)
  } catch (generationError) {
    await supabase.from('courses').delete().eq('id', data.id)
    throw generationError
  }
  return data
}

export async function updateCourse(id: string, input: CourseFormInput): Promise<Tables<'courses'>> {
  const { data, error } = await supabase
    .from('courses')
    .update({ ...input, price: input.price_per_session })
    .eq('id', id)
    .select()
    .single()
  if (error) throw error
  await regenerateCourseOccurrences(id, input.recurrence_rule)
  return data
}
export async function setCourseActive(id: string, active: boolean) {
  const { error } = await supabase.from('courses').update({ active }).eq('id', id).select().single()
  if (error) throw error
}

export async function getSelectableLocations(): Promise<
  Pick<Tables<'locations'>, 'id' | 'name' | 'city'>[]
> {
  const { data, error } = await supabase
    .from('locations')
    .select('id, name, city')
    .eq('is_active', true)
    .order('name')
  if (error) throw error
  return data ?? []
}
export type CoachActivity = Tables<'activities'> & {
  sport: Pick<Tables<'sports'>, 'id' | 'code' | 'name'> | null
  location: Pick<Tables<'locations'>, 'id' | 'name'> | null
  enrolled: number
}

async function getActivityEnrollmentCounts(ids: string[]) {
  const rows: { entity_id: string }[] = []
  if (!ids.length) return countActivityEnrollments(rows)
  for (let from = 0; ; from += PAGE_SIZE) {
    const { data, error } = await supabase
      .from('enrollments')
      .select('entity_id')
      .eq('kind', 'ACTIVITY')
      .eq('status', 'ACTIVE')
      .in('entity_id', ids)
      .order('id')
      .range(from, from + PAGE_SIZE - 1)
    if (error) throw error
    rows.push(...(data ?? []))
    if ((data ?? []).length < PAGE_SIZE) return countActivityEnrollments(rows)
  }
}

export async function getMyActivities(): Promise<CoachActivity[]> {
  const coachId = await uid()
  const { data, error } = await supabase
    .from('activities')
    .select('*, sport:sports(id,code,name), location:locations(id,name)')
    .eq('coach_id', coachId)
    .order('activity_date', { ascending: false })
  if (error) throw error
  const activities = (data ?? []) as unknown as Omit<CoachActivity, 'enrolled'>[]
  const counts = await getActivityEnrollmentCounts(activities.map((a) => a.id))
  return activities.map((a) => ({ ...a, enrolled: counts.get(a.id) ?? 0 }))
}

export async function getActivityById(id: string): Promise<Tables<'activities'> | null> {
  const { data, error } = await supabase.from('activities').select('*').eq('id', id).maybeSingle()
  if (error) throw error
  return data
}

export interface ActivityFormInput {
  currency: 'RON' | 'EUR'
  eur_ron_rate_micros: number | null
  name: string
  description: string | null
  sport_id: string
  location_id: string
  activity_date: string
  start_time: string
  end_time: string
  price: number
  capacity: number | null
  age_from: number | null
  age_to: number | null
}

export async function createActivity(input: ActivityFormInput): Promise<Tables<'activities'>> {
  const coachId = await uid()
  const { data, error } = await supabase
    .from('activities')
    .insert({ ...input, coach_id: coachId, active: true })
    .select()
    .single()
  if (error) throw error
  return data
}

export async function updateActivity(
  id: string,
  input: ActivityFormInput,
): Promise<Tables<'activities'>> {
  const { data, error } = await supabase
    .from('activities')
    .update(input)
    .eq('id', id)
    .select()
    .single()
  if (error) throw error
  return data
}

export async function setActivityActive(id: string, active: boolean) {
  const { error } = await supabase
    .from('activities')
    .update({ active })
    .eq('id', id)
    .select()
    .single()
  if (error) throw error
}
export async function getMyLocations(): Promise<ClubLocation[]> {
  const coachId = await uid()
  const { data, error } = await supabase
    .from('locations')
    .select('*, courses(count)')
    .eq('created_by_user_id', coachId)
    .order('name')
  if (error) throw error
  type Row = Tables<'locations'> & { courses?: { count: number }[] }
  return ((data ?? []) as unknown as Row[]).map(({ courses, ...loc }) => ({
    ...loc,
    courseCount: courses?.[0]?.count ?? 0,
  }))
}

export async function getCurrentCoachId(): Promise<string> {
  return uid()
}

export async function getLocationById(id: string): Promise<Tables<'locations'> | null> {
  const coachId = await uid()
  const { data, error } = await supabase
    .from('locations')
    .select('*')
    .eq('id', id)
    .eq('created_by_user_id', coachId)
    .maybeSingle()
  if (error?.code === '22P02') return null
  if (error) throw error
  return data
}

export interface LocationFormInput {
  name: string
  type: string
  address: string | null
  city: string | null
  lat: number | null
  lng: number | null
  description: string | null
  county?: string | null
  country?: string
}

export async function createLocation(input: LocationFormInput): Promise<Tables<'locations'>> {
  const coachId = await uid()
  const { data, error } = await supabase
    .from('locations')
    .insert({ ...input, created_by_user_id: coachId, is_active: true })
    .select()
    .single()
  if (error) throw error
  return data
}

export async function updateLocation(
  id: string,
  input: LocationFormInput,
): Promise<Tables<'locations'>> {
  const { data, error } = await supabase
    .from('locations')
    .update(input)
    .eq('id', id)
    .select()
    .single()
  if (error) throw error
  return data
}

export async function setLocationActive(id: string, is_active: boolean) {
  const { error } = await supabase
    .from('locations')
    .update({ is_active })
    .eq('id', id)
    .select()
    .single()
  if (error) throw error
}
export type CoachSession = Tables<'course_occurrences'> & {
  course: {
    id: string
    name: string
    location: { name: string } | null
    sport: { id: string; name: string } | null
  } | null
  enrolled_count: number
  marked_count: number
  attendance_recorded: boolean
}

export const PAST_VISIBLE_DAYS = 14

export const SESSION_GROUP_LIMIT = 100

export interface CoachSessionGroups {
  upcoming: CoachSession[]

  past: CoachSession[]

  pastRecentCount: number

  truncated: boolean
}

const SESSION_SELECT =
  '*, course:courses!inner(id, name, coach_id, location:locations(name), sport:sports(id, name))'

const PAGE_SIZE = 1000

const MAX_PAGES = 100

async function selectAllPages<T>(
  run: (from: number, to: number) => PromiseLike<{ data: unknown; error: unknown }>,
): Promise<T[]> {
  const rows: T[] = []
  for (let page = 0; page < MAX_PAGES; page++) {
    const from = page * PAGE_SIZE
    const { data, error } = await run(from, from + PAGE_SIZE - 1)
    if (error) return rows
    const batch = (data ?? []) as T[]
    rows.push(...batch)
    if (batch.length < PAGE_SIZE) break
  }
  return rows
}

export async function getCoachSessions(): Promise<CoachSessionGroups> {
  return loadCoachSessions()
}

export async function getCoachCourseSessions(courseId: string): Promise<CoachSessionGroups> {
  return loadCoachSessions(courseId)
}

async function loadCoachSessions(courseId?: string): Promise<CoachSessionGroups> {
  const coachId = await uid()
  const now = Date.now()
  const nowIso = new Date(now).toISOString()
  const pastCutoff = now - PAST_VISIBLE_DAYS * 24 * 60 * 60 * 1000
  const occurrences = () => {
    const query = supabase
      .from('course_occurrences')
      .select(SESSION_SELECT)
      .eq('course.coach_id', coachId)
    return courseId ? query.eq('course_id', courseId) : query
  }

  const [upcomingRes, pastRes] = await Promise.all([
    occurrences()
      .gte('starts_at', nowIso)
      .order('starts_at', { ascending: true })
      .limit(SESSION_GROUP_LIMIT + 1),
    occurrences()
      .lt('starts_at', nowIso)
      .order('starts_at', { ascending: false })
      .limit(SESSION_GROUP_LIMIT + 1),
  ])
  if (upcomingRes.error) throw upcomingRes.error
  if (pastRes.error) throw pastRes.error

  const rawUpcoming = (upcomingRes.data ?? []) as unknown as CoachSession[]
  const rawPast = (pastRes.data ?? []) as unknown as CoachSession[]
  const truncated = rawUpcoming.length > SESSION_GROUP_LIMIT || rawPast.length > SESSION_GROUP_LIMIT

  const upcoming = rawUpcoming.slice(0, SESSION_GROUP_LIMIT)
  const past = rawPast.slice(0, SESSION_GROUP_LIMIT)
  const pastRecentCount = past.filter((s) => new Date(s.starts_at).getTime() >= pastCutoff).length
  const all = [...upcoming, ...past]
  if (!all.length) return { upcoming, past, pastRecentCount, truncated }

  const courseIds = [...new Set(all.map((s) => s.course?.id).filter(Boolean))] as string[]
  const occurrenceIds = all.map((s) => s.id)
  const [enrollmentRows, attendanceRows] = await Promise.all([
    selectAllPages<{ entity_id: string }>((from, to) =>
      supabase
        .from('enrollments')
        .select('entity_id')
        .eq('kind', 'COURSE')
        .eq('status', 'ACTIVE')
        .in('entity_id', courseIds)
        .order('id', { ascending: true })
        .range(from, to),
    ),
    selectAllPages<{ occurrence_id: string }>((from, to) =>
      supabase
        .from('attendance')
        .select('occurrence_id')
        .in('occurrence_id', occurrenceIds)
        .order('id', { ascending: true })
        .range(from, to),
    ),
  ])

  const enrolled = new Map<string, number>()
  for (const row of enrollmentRows) {
    enrolled.set(row.entity_id, (enrolled.get(row.entity_id) ?? 0) + 1)
  }
  const marked = new Map<string, number>()
  for (const row of attendanceRows) {
    marked.set(row.occurrence_id, (marked.get(row.occurrence_id) ?? 0) + 1)
  }

  const decorate = (s: CoachSession): CoachSession => ({
    ...s,
    enrolled_count: s.course ? (enrolled.get(s.course.id) ?? 0) : 0,
    marked_count: marked.get(s.id) ?? 0,
    attendance_recorded: marked.has(s.id),
  })

  return {
    upcoming: upcoming.map(decorate),
    past: past.map(decorate),
    pastRecentCount,
    truncated,
  }
}

export interface RosterEntry {
  child_id: string
  child_name: string
  child_birth_date: string
  status: 'PRESENT' | 'ABSENT' | null
  package_note?: string | null
}

type EnrolledChild = {
  child: { id: string; name: string; birth_date: string } | null
  remaining_sessions: number | null
  monthly_packages: ExpiringPackage[] | null
}

export async function getSessionRoster(
  courseId: string,
  occurrenceId: string,
  startsAt: string,
): Promise<RosterEntry[]> {
  const [enrollmentsRes, attendanceRes] = await Promise.all([
    supabase
      .from('enrollments')
      .select(
        'remaining_sessions, child:children(id, name, birth_date), monthly_packages:enrollment_monthly_packages(sessions, sessions_used, valid_from, valid_until)',
      )
      .eq('kind', 'COURSE')
      .eq('entity_id', courseId)
      .eq('status', 'ACTIVE'),
    supabase.from('attendance').select('child_id, status').eq('occurrence_id', occurrenceId),
  ])
  if (enrollmentsRes.error) throw enrollmentsRes.error
  if (attendanceRes.error) throw attendanceRes.error

  const attMap = new Map((attendanceRes.data ?? []).map((a) => [a.child_id, a.status]))
  const sessionDate = civilDateInZone(new Date(startsAt), COURSE_TIME_ZONE)
  return ((enrollmentsRes.data ?? []) as unknown as EnrolledChild[])
    .filter((e) => e.child)
    .map((e) => ({
      child_id: e.child!.id,
      child_name: e.child!.name,
      child_birth_date: e.child!.birth_date,
      status: (attMap.get(e.child!.id) as 'PRESENT' | 'ABSENT' | undefined) ?? null,
      package_note: attendancePackageNote(
        e.monthly_packages,
        e.remaining_sessions ?? 0,
        sessionDate,
      ),
    }))
    .sort((a, b) => a.child_name.localeCompare(b.child_name, 'ro'))
}

export { markAttendance, markManyPresent } from './attendance'

export async function getMyCoachProfile() {
  const coachId = await uid()
  const { data: rows, error: profileError } = await supabase.rpc('my_profile')
  if (profileError) throw profileError
  const profile = (rows as Array<{ name: string; phone: string | null; email: string }> | null)?.[0]
  if (!profile) throw new Error('Profilul nu a putut fi citit')

  const { data: coach, error: coachError } = await supabase
    .from('coach_profiles')
    .select('id, bio')
    .eq('user_id', coachId)
    .maybeSingle()
  if (coachError) throw coachError

  return {
    name: profile.name,
    phone: profile.phone,
    email: profile.email,
    bio: coach?.bio ?? '',
  }
}

export async function updateMyCoachProfile(input: {
  name: string
  phone: string | null
  bio: string | null
}) {
  const coachId = await uid()
  const { error: profileError } = await supabase
    .from('profiles')
    .update({ name: input.name, phone: input.phone })
    .eq('id', coachId)
    .select('id')
    .single()
  if (profileError) throw profileError

  const { data: updated, error: coachError } = await supabase
    .from('coach_profiles')
    .update({ bio: input.bio })
    .eq('user_id', coachId)
    .select('id')
  if (coachError) throw coachError

  if (!updated?.length) {
    const { error: insertError } = await supabase
      .from('coach_profiles')
      .insert({ user_id: coachId, bio: input.bio })
    if (insertError) throw insertError
  }
}

export interface CoachStripeStatus {
  hasProfile: boolean
  onboardingComplete: boolean
}

export async function getMyCoachStripeStatus(): Promise<CoachStripeStatus> {
  const coachId = await uid()
  const { data, error } = await supabase
    .from('coach_profiles')
    .select('stripe_onboarding_complete')
    .eq('user_id', coachId)
    .maybeSingle()
  if (error) throw error
  return {
    hasProfile: Boolean(data),
    onboardingComplete: data?.stripe_onboarding_complete ?? false,
  }
}

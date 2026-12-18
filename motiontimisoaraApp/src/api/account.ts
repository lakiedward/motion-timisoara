import { supabase } from '@/lib/supabase'
import { enrollmentOffers, type EnrollmentOffer } from '@/api/enrollment-offers'
import { currentFirst } from '@/api/payments/enrollments'
import type { Tables, TablesInsert } from '@/lib/database.types'

export type Child = Tables<'children'>
export type ChildInput = Omit<TablesInsert<'children'>, 'id' | 'parent_id' | 'created_at'>

export async function getMyChildren(): Promise<Child[]> {
  const { data, error } = await supabase.from('children').select('*').order('name')
  if (error) throw error
  return data ?? []
}

/**
 * Copilul cerut, sau `null` cand nu exista ori nu e al parintelui (RLS il ascunde).
 *
 * `maybeSingle` + aruncarea erorii, nu `single` cu `return null` pe orice esec:
 * altfel „nu exista" si „n-am putut citi" arata la fel pentru apelant, iar ecranul
 * ii spune parintelui ca nu are copilul cand de fapt a picat reteaua.
 */
export async function getChild(id: string): Promise<Child | null> {
  const { data, error } = await supabase.from('children').select('*').eq('id', id).maybeSingle()
  // `22P02` = id-ul din adresa nu e nici macar un uuid valid. Pentru Postgres e o
  // eroare de sintaxa, dar pentru parinte e tot „copilul asta nu exista": niciun
  // rand nu l-ar fi putut potrivi. Restul erorilor sunt esecuri reale si urca.
  if (error) {
    if (error.code === '22P02') return null
    throw error
  }
  return data
}

export async function createChild(input: ChildInput): Promise<Child> {
  const {
    data: { session },
  } = await supabase.auth.getSession()
  if (!session) throw new Error('Not authenticated')
  const { data, error } = await supabase
    .from('children')
    .insert({ ...input, parent_id: session.user.id })
    .select()
    .single()
  if (error) throw error
  return data
}

export const HEALTH_CONSENT_VERSION = '1.0'

export type ChildHealthPending = Tables<'child_health_pending'>

export async function setChildHealthConsent(
  childId: string,
  given: boolean,
): Promise<string | null> {
  const { data, error } = await supabase.rpc('set_child_health_consent', {
    p_child_id: childId,
    p_given: given,
    p_version: HEALTH_CONSENT_VERSION,
  })
  if (error) throw error
  return data
}

export async function getMyChildHealthPending(): Promise<ChildHealthPending[]> {
  const { data, error } = await supabase.from('child_health_pending').select('*')
  if (error) throw error
  return data ?? []
}

export async function updateChild(id: string, input: Partial<ChildInput>): Promise<Child> {
  const { data, error } = await supabase
    .from('children')
    .update(input)
    .eq('id', id)
    .select()
    .single()
  if (error) throw error
  return data
}

/**
 * Intorcea raspunsul brut in loc sa arunce, deci `onError` din pagina nu se
 * declansa niciodata: si o eroare reala afisa „Copilul a fost sters". Acum
 * arunca, si cere randul inapoi cu `.select().single()` ca sa nu treaca drept
 * reusita nici o stergere pe care RLS a filtrat-o.
 */
export async function deleteChild(id: string) {
  const { error } = await supabase.from('children').delete().eq('id', id).select().single()
  if (error) throw error
}

export type MonthlyPackage = Pick<
  Tables<'enrollment_monthly_packages'>,
  'id' | 'sessions' | 'sessions_used' | 'valid_from' | 'valid_until'
> &
  Partial<Pick<Tables<'enrollment_monthly_packages'>, 'validity'>>

export type EnrollmentRow = Tables<'enrollments'> & {
  child: Pick<Tables<'children'>, 'id' | 'name'> | null
  payments: (Pick<
    Tables<'payments'>,
    'id' | 'created_at' | 'amount' | 'currency' | 'pricing_snapshot' | 'status' | 'method' | 'paid_at'
  > & Partial<Pick<Tables<'payments'>, 'deposit_amount' | 'deposit_paid_at' | 'deposit_terms' | 'deposit_terms_version'>>)[]
  monthly_packages?: MonthlyPackage[]
  offerTitle: string | null
  offerPath: string | null
  offer: EnrollmentOffer | null
  competition_registration?: {
    category_name_snapshot: string
    route_name_snapshot: string
  } | null
}

export async function getMyEnrollments(): Promise<EnrollmentRow[]> {
  const { data: userData, error: userError } = await supabase.auth.getUser()
  if (userError) throw userError
  if (!userData.user) throw new Error('Autentificarea este necesară pentru înscrieri')
  const userId = userData.user.id
  const { data: children, error: childrenError } = await supabase
    .from('children')
    .select('id')
    .eq('parent_id', userId)
  if (childrenError) throw childrenError
  const childIds = (children ?? []).map((child) => child.id)
  const participantFilter = childIds.length
    ? `adult_profile_id.eq.${userId},child_id.in.(${childIds.join(',')})`
    : `adult_profile_id.eq.${userId}`
  const { data, error } = await supabase
    .from('enrollments')
    .select(
      '*, child:children(id,name), payments(id,created_at,amount,currency,pricing_snapshot,status,method,paid_at,deposit_amount,deposit_paid_at,deposit_terms,deposit_terms_version), monthly_packages:enrollment_monthly_packages(id,sessions,sessions_used,valid_from,valid_until,validity), competition_registration:competition_registrations(category_name_snapshot,route_name_snapshot)',
    )
    .or(participantFilter)
    .order('created_at', { ascending: false })
  if (error) throw error
  const rows = (data ?? []) as unknown as Omit<EnrollmentRow, 'offerTitle' | 'offerPath' | 'offer'>[]
  if (!rows.length) return []
  const offers = await enrollmentOffers(rows)
  return rows.map((row) => {
    const offer = offers.get(`${row.kind}:${row.entity_id}`) ?? null
    return {
      ...row,
      payments: currentFirst(row.payments ?? []),
      offerTitle: offer?.title || null,
      offerPath: offer?.path ?? null,
      offer,
    }
  })
}

/** Attendance for a child, joined to occurrence + course, newest first. */
export type AttendanceRow = Tables<'attendance'> & {
  occurrence: { starts_at: string; course: { name: string } | null } | null
}

/**
 * Un cod QR nou pentru copil. Din clipa asta vechiul cod nu mai e recunoscut de
 * nimeni, de asta baza îl lasă doar părintelui (sau adminului), nu antrenorului
 * care poate vedea copilul. Întoarce tokenul nou, ca ecranul să-l deseneze fără
 * o a doua citire.
 */
export async function regenereazaCodulCopilului(childId: string): Promise<string> {
  const { data, error } = await supabase.rpc('regenereaza_codul_copilului', { p_child_id: childId })
  if (error) throw error
  return data
}

export async function getChildAttendance(childId: string): Promise<AttendanceRow[]> {
  const { data, error } = await supabase
    .from('attendance')
    .select('*, occurrence:course_occurrences(starts_at, course:courses(name))')
    .eq('child_id', childId)
  if (error) throw error
  return (data ?? []) as unknown as AttendanceRow[]
}

/**
 * Prezenta mai multor copii deodata, pentru vederea „Toti copiii".
 *
 * Un singur `.in(...)` in loc de cate o cerere per copil: politica `attendance_select`
 * restrange oricum randurile la copiii parintelui, deci lista de id-uri e o comoditate
 * pentru client, nu o masura de securitate. Randul poarta `child_id`, deci numele se
 * pune din lista de copii deja incarcata — fara join in plus.
 */
export async function getChildrenAttendance(childIds: string[]): Promise<AttendanceRow[]> {
  if (!childIds.length) return []
  const { data, error } = await supabase
    .from('attendance')
    .select('*, occurrence:course_occurrences(starts_at, course:courses(name))')
    .in('child_id', childIds)
  if (error) throw error
  return (data ?? []) as unknown as AttendanceRow[]
}

export interface CampAttendanceRow {
  id: string
  child_id: string
  camp_id: string
  camp_title: string
  period_start: string
  period_end: string
  arrived_at: string
  departed_at: string | null
}

export async function getMyChildrenCampAttendance(): Promise<CampAttendanceRow[]> {
  const { data, error } = await supabase.rpc('get_my_children_camp_attendance')
  if (error) throw error
  return (data ?? []) as CampAttendanceRow[]
}

export function childAge(birthDate: string): number {
  const d = new Date(birthDate)
  const now = new Date()
  let age = now.getFullYear() - d.getFullYear()
  const m = now.getMonth() - d.getMonth()
  if (m < 0 || (m === 0 && now.getDate() < d.getDate())) age--
  return age
}

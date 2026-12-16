import { invokeCheckoutFunction } from '@/api/checkout'
import { supabase } from '@/lib/supabase'
import type { Tables } from '@/lib/database.types'

type CountableTable = 'profiles' | 'clubs' | 'courses' | 'camps' | 'competitions'

export const NEW_USERS_WINDOW_MS = 7 * 24 * 60 * 60 * 1000
export const POSTGREST_MAX_ROWS = 1000

export type AdminStatKey =
  | 'users'
  | 'coaches'
  | 'clubs'
  | 'pendingClubs'
  | 'courses'
  | 'camps'
  | 'competitions'
  | 'newUsers7d'
  | 'activeInviteCodes'

export type AdminStatCell = {
  value: number | null
  error: string | null
  capped?: boolean
}

export type AdminStats = Record<AdminStatKey, AdminStatCell>

const STAT_LOAD_ERROR: Record<AdminStatKey, string> = {
  users: 'Nu am putut încărca numărul de utilizatori.',
  coaches: 'Nu am putut încărca numărul de antrenori.',
  clubs: 'Nu am putut încărca numărul de cluburi.',
  pendingClubs: 'Nu am putut încărca cluburile de aprobat.',
  courses: 'Nu am putut încărca numărul de cursuri.',
  camps: 'Nu am putut încărca numărul de tabere.',
  competitions: 'Nu am putut încărca numărul de concursuri.',
  newUsers7d: 'Nu am putut încărca utilizatorii noi (7 zile).',
  activeInviteCodes: 'Nu am putut încărca codurile invitație.',
}

export type AdminUser = Pick<
  Tables<'profiles'>,
  'id' | 'name' | 'email' | 'role' | 'enabled' | 'created_at'
>

function okCell(value: number, capped = false): AdminStatCell {
  return { value, error: null, capped }
}

function errCell(key: AdminStatKey): AdminStatCell {
  return { value: null, error: STAT_LOAD_ERROR[key] }
}

export function formatAdminCount(value: number, capped = false): string {
  const text = value.toLocaleString('ro-RO')
  return capped ? `${text}+` : text
}

async function countRows(table: CountableTable): Promise<number> {
  const { count, error } = await supabase.from(table).select('id', { count: 'exact', head: true })
  if (error) throw error
  return count ?? 0
}

async function countCoaches(): Promise<AdminStatCell> {
  const { count, error } = await supabase
    .from('profiles')
    .select('id', { count: 'exact', head: true })
    .eq('role', 'COACH')
  if (error) return errCell('coaches')
  return okCell(count ?? 0)
}

async function countOrError(table: CountableTable, key: AdminStatKey): Promise<AdminStatCell> {
  try {
    return okCell(await countRows(table))
  } catch {
    return errCell(key)
  }
}

export type InviteCodeStatus = 'active' | 'used' | 'expired'

export function inviteCodeStatus(
  code: { current_uses: number; max_uses: number; expires_at: string | null },
  now = Date.now(),
): InviteCodeStatus {
  if (code.current_uses >= code.max_uses) return 'used'
  if (code.expires_at && new Date(code.expires_at).getTime() <= now) return 'expired'
  return 'active'
}

export function isActiveInviteCode(
  code: { current_uses: number; max_uses: number; expires_at: string | null },
  now = Date.now(),
): boolean {
  return inviteCodeStatus(code, now) === 'active'
}

export function countCreatedSince(rows: { created_at: string }[], sinceMs: number): number {
  return rows.filter((row) => new Date(row.created_at).getTime() >= sinceMs).length
}

function asFiniteCount(value: unknown): number | null {
  const n = typeof value === 'string' ? Number(value) : value
  return typeof n === 'number' && Number.isFinite(n) ? n : null
}

type CountedStats = Omit<AdminStats, 'pendingClubs'>

function statsFromRpc(row: Record<string, unknown>): CountedStats | null {
  const mapped: Array<[keyof CountedStats, unknown]> = [
    ['users', row.users],
    ['coaches', row.coaches],
    ['clubs', row.clubs],
    ['courses', row.courses],
    ['camps', row.camps],
    ['competitions', row.competitions],
    ['newUsers7d', row.new_users_7d],
    ['activeInviteCodes', row.active_invite_codes],
  ]
  const cells = {} as CountedStats
  for (const [key, raw] of mapped) {
    const value = asFiniteCount(raw)
    if (value === null) return null
    cells[key] = okCell(value)
  }
  return cells
}

async function tryAdminStatsRpc(): Promise<CountedStats | null> {
  const { data, error } = await supabase.rpc('admin_stats' as never)
  if (error) return null
  const row = (Array.isArray(data) ? data[0] : data) as Record<string, unknown> | undefined
  if (!row || typeof row !== 'object') return null
  return statsFromRpc(row)
}

async function countNewUsers7d(now: number): Promise<AdminStatCell> {
  const sinceIso = new Date(now - NEW_USERS_WINDOW_MS).toISOString()
  const filtered = await supabase
    .from('profiles')
    .select('id', { count: 'exact', head: true })
    .gte('created_at', sinceIso)
  if (!filtered.error) return okCell(filtered.count ?? 0)

  try {
    const rows = await getAllUsers()
    const since = now - NEW_USERS_WINDOW_MS
    const value = countCreatedSince(rows, since)
    const oldest = rows[rows.length - 1]
    const windowUnclosed =
      rows.length >= POSTGREST_MAX_ROWS &&
      oldest !== undefined &&
      new Date(oldest.created_at).getTime() >= since
    return okCell(value, windowUnclosed)
  } catch {
    return errCell('newUsers7d')
  }
}

async function countActiveInviteCodes(now: number): Promise<AdminStatCell> {
  const { data, error } = await supabase
    .from('coach_invitation_codes')
    .select('current_uses, max_uses, expires_at')
  if (error) return errCell('activeInviteCodes')
  const rows = data ?? []
  return okCell(
    rows.filter((code) => isActiveInviteCode(code, now)).length,
    rows.length >= POSTGREST_MAX_ROWS,
  )
}

function fromSettled(
  result: PromiseSettledResult<AdminStatCell>,
  key: AdminStatKey,
): AdminStatCell {
  return result.status === 'fulfilled' ? result.value : errCell(key)
}

async function countPendingClubs(): Promise<AdminStatCell> {
  try {
    const clubs = await getAllClubs()
    return okCell(clubs.filter((club) => !club.approved_at && !club.rejected_at).length)
  } catch {
    return errCell('pendingClubs')
  }
}

export async function getAdminStats(now = Date.now()): Promise<AdminStats> {
  const [fromRpc, pendingClubs] = await Promise.all([tryAdminStatsRpc(), countPendingClubs()])
  if (fromRpc) return { ...fromRpc, pendingClubs }

  const [users, coaches, clubs, courses, camps, competitions, newUsers7d, activeInviteCodes] =
    await Promise.allSettled([
      countOrError('profiles', 'users'),
      countCoaches(),
      countOrError('clubs', 'clubs'),
      countOrError('courses', 'courses'),
      countOrError('camps', 'camps'),
      countOrError('competitions', 'competitions'),
      countNewUsers7d(now),
      countActiveInviteCodes(now),
    ])
  return {
    users: fromSettled(users, 'users'),
    coaches: fromSettled(coaches, 'coaches'),
    clubs: fromSettled(clubs, 'clubs'),
    pendingClubs,
    courses: fromSettled(courses, 'courses'),
    camps: fromSettled(camps, 'camps'),
    competitions: fromSettled(competitions, 'competitions'),
    newUsers7d: fromSettled(newUsers7d, 'newUsers7d'),
    activeInviteCodes: fromSettled(activeInviteCodes, 'activeInviteCodes'),
  }
}

export async function getAllUsers(): Promise<AdminUser[]> {
  const { data, error } = await supabase.rpc('admin_users')
  if (error) throw error
  return (data as AdminUser[] | null) ?? []
}

export type SetUserEnabledResult = { userId: string; enabled: boolean }

export async function setUserEnabled(id: string, enabled: boolean) {
  return invokeCheckoutFunction<SetUserEnabledResult>('admin-set-user-enabled', {
    userId: id,
    enabled,
  })
}

export {
  createSport,
  updateSport,
  setSportDefaultPhoto,
  clearSportDefaultPhoto,
  deleteSport,
} from './sports/admin-sports'

export type InviteCode = Tables<'coach_invitation_codes'>

export async function getCoachInviteCodes(): Promise<InviteCode[]> {
  const { data, error } = await supabase
    .from('coach_invitation_codes')
    .select('*')
    .order('created_at', { ascending: false })
  if (error) throw error
  return data ?? []
}

function randomCode(): string {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'
  let s = ''
  for (let i = 0; i < 8; i++) s += alphabet[Math.floor(Math.random() * alphabet.length)]
  return `COACH-${s}`
}

export async function generateCoachInviteCode(
  maxUses = 1,
  expiresAt: string | null = null,
): Promise<string> {
  if (!Number.isInteger(maxUses) || maxUses < 1 || maxUses > 2147483647) {
    throw new Error('Numărul maxim de utilizări trebuie să fie un întreg între 1 și 2147483647.')
  }
  if (
    expiresAt !== null &&
    (!Number.isFinite(Date.parse(expiresAt)) || Date.parse(expiresAt) <= Date.now())
  ) {
    throw new Error('Expirarea trebuie să fie în viitor.')
  }
  const {
    data: { session },
  } = await supabase.auth.getSession()
  if (!session) throw new Error('Not authenticated')
  const code = randomCode()
  const { error } = await supabase.from('coach_invitation_codes').insert({
    code,
    created_by_admin_id: session.user.id,
    max_uses: maxUses,
    current_uses: 0,
    expires_at: expiresAt,
  })
  if (error) throw error
  return code
}

export async function deleteInviteCode(id: string) {
  const { error } = await supabase
    .from('coach_invitation_codes')
    .delete()
    .eq('id', id)
    .select()
    .single()
  if (error) throw error
}

export interface CreatedCoach {
  userId: string
  email: string
  tempPassword: string
  clubId: string | null
}

export async function createCoachAccount(input: {
  name: string
  email: string
  phone?: string
  clubId?: string
}): Promise<CreatedCoach> {
  const { data, error } = await supabase.functions.invoke('create-managed-coach', { body: input })
  if (error) {
    let msg = 'Nu am putut crea antrenorul.'
    const ctx = (error as { context?: Response })?.context
    if (ctx && typeof ctx.json === 'function') {
      try {
        const b = await ctx.json()
        if (b?.error) msg = b.error as string
      } catch {
        msg = 'Nu am putut crea antrenorul.'
      }
    }
    throw new Error(msg)
  }
  if (
    !data ||
    typeof data.userId !== 'string' ||
    !data.userId ||
    typeof data.email !== 'string' ||
    !data.email ||
    typeof data.tempPassword !== 'string' ||
    !data.tempPassword
  ) {
    throw new Error('Răspunsul nu confirmă un cont de antrenor finalizat.')
  }
  const clubId = typeof data.clubId === 'string' ? data.clubId : null
  if (clubId !== (input.clubId ?? null)) {
    throw new Error('Răspunsul nu confirmă clubul ales pentru antrenor.')
  }
  return { userId: data.userId, email: data.email, tempPassword: data.tempPassword, clubId }
}

export type AdminClub = Pick<
  Tables<'clubs'>,
  | 'id'
  | 'name'
  | 'city'
  | 'email'
  | 'phone'
  | 'company_cui'
  | 'company_name'
  | 'company_address'
  | 'company_reg_number'
  | 'approved_at'
  | 'rejected_at'
  | 'rejection_reason'
> & {
  rejection_kind: ClubRejectionKind | null
  rejected_by_name: string | null
} & Partial<ClubPreviousRejection> &
  Partial<ClubOwner>

export type ClubOwner = {
  owner_user_id: string | null
  owner_name: string | null
  owner_email: string | null
  owner_role: string | null
}

export type ClubPreviousRejection = {
  previous_rejection_kind: ClubRejectionKind | null
  previous_rejection_reason: string | null
  previous_rejected_at: string | null
  previous_rejected_by_name: string | null
  resubmitted_at: string | null
  resubmit_count: number
}

export type ClubRejectionKind = 'REJECTED' | 'WITHDRAWN'

export async function getAllClubs(): Promise<AdminClub[]> {
  const { data, error } = await supabase.rpc('admin_clubs')
  if (error) throw error
  return (data as AdminClub[] | null) ?? []
}

export async function approveClub(id: string) {
  const { error } = await supabase.rpc('approve_club', { p_club_id: id })
  if (error) throw error
}

const CLUB_DECISION_ERRORS: Record<string, string> = {
  club_rejection_reason: 'Scrie un motiv între 10 și 500 de caractere.',
  club_already_approved: 'Clubul a fost aprobat între timp. Reîncarcă lista.',
  club_not_approved: 'Clubul nu mai e aprobat. Reîncarcă lista.',
}

async function decideClub(rpc: 'reject_club' | 'unapprove_club', id: string, reason: string) {
  const { error } = await supabase.rpc(rpc, { p_club_id: id, p_reason: reason.trim() })
  if (error) {
    const known = error.hint ? CLUB_DECISION_ERRORS[error.hint] : undefined
    throw new Error(
      known ?? (rpc === 'reject_club' ? 'Nu am putut respinge clubul.' : 'Nu am putut retrage aprobarea.'),
      { cause: error },
    )
  }
}

export function rejectClub(id: string, reason: string) {
  return decideClub('reject_club', id, reason)
}

export function withdrawClubApproval(id: string, reason: string) {
  return decideClub('unapprove_club', id, reason)
}

export type CourseEnrollmentCounts = { active: number; pending: number }

export type AdminCourse = Tables<'courses'> & {
  sport: Pick<Tables<'sports'>, 'name'> | null
  coach: Pick<Tables<'profiles'>, 'name'> | null
  location: Pick<Tables<'locations'>, 'name'> | null
  club: Pick<Tables<'clubs'>, 'name' | 'approved_at'> | null
  enrollments: CourseEnrollmentCounts
}

async function getCourseEnrollmentRows() {
  const rows: { entity_id: string; status: string }[] = []
  for (let from = 0; ; from += POSTGREST_MAX_ROWS) {
    const { data, error } = await supabase
      .from('enrollments')
      .select('entity_id, status')
      .eq('kind', 'COURSE')
      .in('status', ['ACTIVE', 'PENDING'])
      .order('id')
      .range(from, from + POSTGREST_MAX_ROWS - 1)
    if (error) throw error
    rows.push(...(data ?? []))
    if ((data ?? []).length < POSTGREST_MAX_ROWS) return rows
  }
}

export function countCourseEnrollments(rows: { entity_id: string; status: string }[]) {
  const counts = new Map<string, CourseEnrollmentCounts>()
  for (const row of rows) {
    const c = counts.get(row.entity_id) ?? { active: 0, pending: 0 }
    if (row.status === 'ACTIVE') c.active += 1
    else if (row.status === 'PENDING') c.pending += 1
    counts.set(row.entity_id, c)
  }
  return counts
}

export async function getAllCourses(): Promise<AdminCourse[]> {
  const [courses, enrollments] = await Promise.all([
    supabase
      .from('courses')
      .select(
        '*, sport:sports(name), coach:profiles(name), location:locations(name), club:clubs(name,approved_at)',
      )
      .order('name')
      .order('price_per_session')
      .order('id'),
    getCourseEnrollmentRows(),
  ])
  if (courses.error) throw courses.error

  const counts = countCourseEnrollments(enrollments)
  return ((courses.data ?? []) as unknown as Omit<AdminCourse, 'enrollments'>[]).map((c) => ({
    ...c,
    enrollments: counts.get(c.id) ?? { active: 0, pending: 0 },
  }))
}

export async function setCourseActiveAdmin(id: string, active: boolean) {
  const { error } = await supabase.from('courses').update({ active }).eq('id', id).select().single()
  if (error) throw error
}

export async function getCoachesForSelect(): Promise<{ user_id: string; name: string }[]> {
  const { data, error } = await supabase
    .from('coach_profiles')
    .select('user_id, profile:profiles(name)')
  if (error) throw error
  type Row = { user_id: string; profile: { name: string } | null }
  return ((data ?? []) as unknown as Row[])
    .map((r) => ({ user_id: r.user_id, name: r.profile?.name ?? '—' }))
    .sort((a, b) => a.name.localeCompare(b.name, 'ro'))
}

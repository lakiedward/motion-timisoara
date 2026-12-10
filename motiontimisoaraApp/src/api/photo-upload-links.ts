import { supabase } from '@/lib/supabase'

export const PHOTO_PLACES = [
  'course_hero',
  'course_gallery',
  'activity_hero',
  'activity_gallery',
  'camp_hero',
  'camp_gallery',
  'club_logo',
  'club_hero',
  'profile_photo',
] as const

export type PhotoPlace = (typeof PHOTO_PLACES)[number]

export type PhotoUploadLinkStatus = 'ready' | 'expired' | 'used' | 'not_found' | 'target_missing'

export type PhotoUploadLink = {
  status: PhotoUploadLinkStatus
  id: string
  place: PhotoPlace | null
  targetId: string | null
  targetName: string | null
  expiresAt: string | null
  usedAt: string | null
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

const TARGET: Record<PhotoPlace, { table: 'courses' | 'activities' | 'camps' | 'clubs'; name: string } | null> = {
  course_hero: { table: 'courses', name: 'name' },
  course_gallery: { table: 'courses', name: 'name' },
  activity_hero: { table: 'activities', name: 'name' },
  activity_gallery: { table: 'activities', name: 'name' },
  camp_hero: { table: 'camps', name: 'title' },
  camp_gallery: { table: 'camps', name: 'title' },
  club_logo: { table: 'clubs', name: 'name' },
  club_hero: { table: 'clubs', name: 'name' },
  profile_photo: null,
}

function empty(id: string, status: PhotoUploadLinkStatus): PhotoUploadLink {
  return { status, id, place: null, targetId: null, targetName: null, expiresAt: null, usedAt: null }
}

async function targetName(place: PhotoPlace, targetId: string): Promise<string | null | undefined> {
  const target = TARGET[place]
  if (!target) return null
  const { data, error } = await supabase
    .from(target.table as 'courses')
    .select(target.name as 'name')
    .eq('id', targetId)
    .maybeSingle()
  if (error) throw error
  if (!data) return undefined
  return ((data as Record<string, string | null>)[target.name] ?? null) || null
}

export async function getPhotoUploadLink(linkId: string, now: Date = new Date()): Promise<PhotoUploadLink> {
  if (!UUID_RE.test(linkId)) return empty(linkId, 'not_found')
  const { data, error } = await supabase
    .from('photo_upload_links')
    .select('id, place, target_id, expires_at, used_at')
    .eq('id', linkId)
    .maybeSingle()
  if (error) throw error
  if (!data) return empty(linkId, 'not_found')
  const place = data.place as PhotoPlace
  const base = {
    id: data.id,
    place,
    targetId: data.target_id,
    expiresAt: data.expires_at,
    usedAt: data.used_at,
  }
  if (data.used_at) return { ...base, status: 'used', targetName: null }
  if (new Date(data.expires_at).getTime() <= now.getTime()) return { ...base, status: 'expired', targetName: null }
  const name = await targetName(place, data.target_id)
  if (name === undefined) return { ...base, status: 'target_missing', targetName: null }
  return { ...base, status: 'ready', targetName: name }
}

export async function markPhotoUploadLinkUsed(linkId: string): Promise<boolean> {
  const { data, error } = await supabase
    .from('photo_upload_links')
    .update({ used_at: new Date().toISOString() })
    .eq('id', linkId)
    .select('id')
  if (error) throw error
  return (data ?? []).length > 0
}

export async function createPhotoUploadLink(
  place: PhotoPlace,
  targetId: string,
): Promise<{ id: string; expiresAt: string }> {
  const { data, error } = await supabase
    .from('photo_upload_links')
    .insert({ place, target_id: targetId })
    .select('id, expires_at')
    .single()
  if (error) throw error
  return { id: data.id, expiresAt: data.expires_at }
}
